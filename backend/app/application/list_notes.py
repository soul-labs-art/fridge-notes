from dataclasses import dataclass
from datetime import UTC, datetime

from app.domain.entities import Note
from app.domain.errors import FridgeNotFoundError, FutureInstantError
from app.domain.ports import UnitOfWorkFactory


@dataclass(frozen=True)
class NotesView:
    at: datetime
    notes: list[Note]


class ListCurrentNotes:
    """The fridge as it is now: visible notes that have not expired, ordered by z."""

    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, slug: str) -> NotesView:
        async with self._uow_factory() as uow:
            fridge = await uow.fridges.get_by_slug(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            now = datetime.now(UTC)
            notes = await uow.notes.list_visible(fridge.id, now)
        return NotesView(now, notes)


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
        return NotesView(at, notes)
