from dataclasses import dataclass
from datetime import UTC, datetime

from app.domain.entities import Fridge
from app.domain.errors import FridgeNotFoundError
from app.domain.ports import UnitOfWorkFactory


@dataclass(frozen=True)
class FridgeSummary:
    fridge: Fridge
    visible_count: int


class GetFridge:
    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, slug: str) -> FridgeSummary:
        async with self._uow_factory() as uow:
            fridge = await uow.fridges.get_by_slug(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            visible_count = await uow.notes.count_visible(fridge.id, datetime.now(UTC))
        return FridgeSummary(fridge, visible_count)
