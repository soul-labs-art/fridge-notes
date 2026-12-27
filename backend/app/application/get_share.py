from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from app.domain.entities import Note, StampView
from app.domain.errors import FridgeNotFoundError, FutureInstantError, NoteNotFoundError
from app.domain.ports import UnitOfWorkFactory


@dataclass(frozen=True)
class ShareView:
    at: datetime
    notes: list[Note]
    stamps: dict[UUID, StampView]


class GetShare:
    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, slug: str, at: datetime | None, note_id: UUID | None) -> ShareView:
        now = datetime.now(UTC)
        if at is not None and at > now:
            raise FutureInstantError
        async with self._uow_factory() as uow:
            fridge = await uow.fridges.get_by_slug(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            if note_id is None:
                assert at is not None
                notes = await uow.notes.list_as_of(fridge.id, at)
                return ShareView(
                    at, notes, await uow.stamps.views([note.id for note in notes], at=at)
                )
            note = await uow.notes.get_public(fridge.id, note_id)
            if note is None:
                raise NoteNotFoundError(str(note_id))
            return ShareView(now, [note], await uow.stamps.views([note.id]))
