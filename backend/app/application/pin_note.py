from dataclasses import dataclass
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
from app.domain.errors import FridgeNotFoundError
from app.domain.events import NoteFallen, NotePinned
from app.domain.ports import EventBus, UnitOfWorkFactory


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


class PinNote:
    def __init__(self, uow_factory: UnitOfWorkFactory, events: EventBus) -> None:
        self._uow_factory = uow_factory
        self._events = events

    async def execute(self, command: PinNoteCommand) -> Note:
        async with self._uow_factory() as uow:
            # Parallel pins of one fridge queue here, so the capacity check below is exact.
            fridge = await uow.fridges.get_by_slug_for_update(command.fridge_slug)
            if fridge is None:
                raise FridgeNotFoundError(command.fridge_slug)
            now = datetime.now(UTC)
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
                    author_hash=None,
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
            await uow.commit()
        await self._events.publish(NotePinned(note))
        for note_id in fallen_ids:
            await self._events.publish(NoteFallen(note_id, now))
        return note
