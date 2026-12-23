from dataclasses import dataclass, field
from datetime import UTC, datetime
from uuid import UUID

from app.domain.errors import FridgeNotFoundError, NoteNotFoundError, RateLimitedError
from app.domain.events import NoteHidden
from app.domain.ports import ClientIdentity, RateLimiter, UnitOfWorkFactory


@dataclass(frozen=True)
class ReportNoteCommand:
    fridge_slug: str
    note_id: str
    client_ip: str = field(repr=False)


@dataclass(frozen=True)
class ReportResult:
    hidden: bool


class ReportNote:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        identity: ClientIdentity,
        rate_limiter: RateLimiter,
    ) -> None:
        self._uow_factory = uow_factory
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
            try:
                note_id = UUID(command.note_id)
            except ValueError:  # no note has an id that is no UUID
                raise NoteNotFoundError(command.note_id) from None
            note = await uow.notes.get_visible(fridge.id, note_id, now)
            if note is None:
                raise NoteNotFoundError(command.note_id)
            if await uow.reports.has_reported(note.id, reporter_hash):
                return ReportResult(hidden=False)  # nothing is stored, so no limit applies
            earlier = await uow.reports.reported_since(
                fridge.id, reporter_hash, now - self._rate_limiter.window
            )
            retry_after = self._rate_limiter.retry_after(earlier, now)
            if retry_after is not None:
                raise RateLimitedError(retry_after)
            await uow.reports.add(note.id, reporter_hash, now)
            report_count = await uow.reports.count(note.id)
            hidden = report_count >= fridge.report_threshold
            await uow.notes.set_reports(note.id, report_count, hidden)
            if hidden:
                await uow.events.publish(NoteHidden(note.id, fridge.id))
            await uow.commit()
        return ReportResult(hidden)
