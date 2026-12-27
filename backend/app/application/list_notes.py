from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from app.domain.entities import Note, StampView
from app.domain.errors import FridgeNotFoundError, FutureInstantError
from app.domain.ports import UnitOfWorkFactory


@dataclass(frozen=True)
class NotesView:
    at: datetime
    notes: list[Note]
    stamps: dict[UUID, StampView]


class ListCurrentNotes:
    """The fridge as it is now: visible notes that have not expired, ordered by z."""

    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, slug: str, stamper_hash: bytes) -> NotesView:
        async with self._uow_factory() as uow:
            fridge = await uow.fridges.get_by_slug(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            now = datetime.now(UTC)
            notes = await uow.notes.list_visible(fridge.id, now)
            stamps = await uow.stamps.views([note.id for note in notes], stamper_hash=stamper_hash)
        return NotesView(now, notes, stamps)


class ListNotesAsOf:
    """The fridge exactly as it was at an instant in the past (time travel)."""

    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, slug: str, at: datetime) -> NotesView:
        if at > datetime.now(UTC):
            raise FutureInstantError
        async with self._uow_factory() as uow:
            fridge = await uow.fridges.get_by_slug(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            notes = await uow.notes.list_as_of(fridge.id, at)
            stamps = await uow.stamps.views([note.id for note in notes], at=at)
        return NotesView(at, notes, stamps)
