from dataclasses import dataclass, field
from datetime import UTC, datetime
from uuid import UUID

from app.domain.errors import FridgeNotFoundError, NoteNotFoundError, RateLimitedError
from app.domain.events import NoteHidden
from app.domain.ports import ClientIdentity, EventBus, RateLimiter, UnitOfWorkFactory


@dataclass(frozen=True)
class ReportNoteCommand:
    fridge_slug: str
    note_id: UUID
    client_ip: str = field(repr=False)


@dataclass(frozen=True)
class ReportResult:
    hidden: bool


class ReportNote:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        events: EventBus,
        identity: ClientIdentity,
        rate_limiter: RateLimiter,
    ) -> None:
        self._uow_factory = uow_factory
        self._events = events
        self._identity = identity
        self._rate_limiter = rate_limiter

    async def execute(self, command: ReportNoteCommand) -> ReportResult:
        reporter_hash = self._identity.hash(command.client_ip)
        async with self._uow_factory() as uow:
            # Reports of one fridge queue here: the reporter's earlier reports and the distinct
            # count below are read while no other report can be added, so neither can be raced.
            fridge = await uow.fridges.get_by_slug_for_update(command.fridge_slug)
            if fridge is None:
                raise FridgeNotFoundError(command.fridge_slug)
            now = datetime.now(UTC)
            note = await uow.notes.get_visible(fridge.id, command.note_id, now)
            if note is None:
                raise NoteNotFoundError(str(command.note_id))
            earlier = await uow.reports.reported_since(
                fridge.id, reporter_hash, now - self._rate_limiter.window
            )
            retry_after = self._rate_limiter.retry_after(earlier, now)
            if retry_after is not None:
                raise RateLimitedError(retry_after)
            if not await uow.reports.add(note.id, reporter_hash, now):
                return ReportResult(hidden=False)  # already reported by this visitor
            report_count = await uow.reports.count(note.id)
            hidden = report_count >= fridge.report_threshold
            await uow.notes.set_reports(note.id, report_count, hidden)
            await uow.commit()
        if hidden:
            await self._events.publish(NoteHidden(note.id))
        return ReportResult(hidden)
