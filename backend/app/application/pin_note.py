from dataclasses import dataclass, field
from datetime import UTC, datetime
from uuid import uuid4

from app.domain.entities import (
    Drawing,
    Note,
    NoteStatus,
    NoteText,
    PaperShape,
    StickerPlacement,
)
from app.domain.errors import FridgeNotFoundError, RateLimitedError, TextRejectedError
from app.domain.events import NoteFallen, NotePinned
from app.domain.ports import ClientIdentity, RateLimiter, TextFilter, UnitOfWorkFactory


@dataclass(frozen=True)
class PinNoteCommand:
    fridge_slug: str
    paper: str
    paper_shape: PaperShape
    x: float
    y: float
    rotation: float
    text: NoteText | None
    drawing: Drawing
    stickers: list[StickerPlacement]
    client_ip: str = field(repr=False)


class PinNote:
    def __init__(
        self,
        uow_factory: UnitOfWorkFactory,
        identity: ClientIdentity,
        rate_limiter: RateLimiter,
        text_filter: TextFilter,
    ) -> None:
        self._uow_factory = uow_factory
        self._identity = identity
        self._rate_limiter = rate_limiter
        self._text_filter = text_filter

    async def execute(self, command: PinNoteCommand) -> Note:
        if command.text is not None and not self._text_filter.allows(command.text["body"]):
            raise TextRejectedError
        author_hash = self._identity.hash(command.client_ip)
        async with self._uow_factory() as uow:
            # Parallel pins of one fridge queue here, so the capacity check below is exact and so
            # is the rate limit: the author's earlier notes are read while no one else can add one.
            fridge = await uow.fridges.get_by_slug_for_update(command.fridge_slug)
            if fridge is None:
                raise FridgeNotFoundError(command.fridge_slug)
            now = datetime.now(UTC)
            earlier = await uow.notes.posted_since(
                fridge.id, author_hash, now - self._rate_limiter.window
            )
            retry_after = self._rate_limiter.retry_after(earlier, now)
            if retry_after is not None:
                raise RateLimitedError(retry_after)
            note = await uow.notes.add(
                Note(
                    id=uuid4(),
                    fridge_id=fridge.id,
                    text=command.text,
                    paper=command.paper,
                    paper_shape=command.paper_shape,
                    x=command.x,
                    y=command.y,
                    rotation=command.rotation,
                    drawing=command.drawing,
                    stickers=command.stickers,
                    author_hash=author_hash,
                    status=NoteStatus.VISIBLE,
                    report_count=0,
                    created_at=now,
                    expires_at=now + fridge.note_ttl,
                    fell_at=None,
                )
            )
            overflow = await uow.notes.count_visible(fridge.id, now) - fridge.capacity
            fallen_ids = (
                await uow.notes.oldest_visible_ids(fridge.id, now, overflow) if overflow > 0 else []
            )
            await uow.notes.mark_fallen(fallen_ids, now)
            # Announced inside the transaction and the fridge lock: delivery happens on commit,
            # in commit order, so no one hears a note fall before it was pinned.
            await uow.events.publish(NotePinned(note))
            for note_id in fallen_ids:
                await uow.events.publish(NoteFallen(note_id, fridge.id, now))
            await uow.commit()
        return note
