from dataclasses import dataclass
from datetime import UTC, datetime

from app.domain.entities import Note
from app.domain.errors import FridgeNotFoundError
from app.domain.ports import UnitOfWorkFactory


@dataclass(frozen=True)
class CurrentView:
    at: datetime
    notes: list[Note]


class ListCurrentNotes:
    """The fridge as it is now: visible notes that have not expired, ordered by z."""

    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, slug: str) -> CurrentView:
        async with self._uow_factory() as uow:
            fridge = await uow.fridges.get_by_slug(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            now = datetime.now(UTC)
            notes = await uow.notes.list_visible(fridge.id, now)
        return CurrentView(now, notes)
