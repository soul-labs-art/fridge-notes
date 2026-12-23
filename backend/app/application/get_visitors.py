from datetime import UTC, date, datetime

from app.domain.entities import DayVisitors
from app.domain.errors import FridgeNotFoundError, FutureInstantError
from app.domain.ports import UnitOfWorkFactory


class GetVisitors:
    """Lifetime visits, optionally at a past instant or for a single UTC day."""

    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, slug: str, day: date | None, at: datetime | None) -> DayVisitors:
        now = datetime.now(UTC)
        if (day is not None and day > now.date()) or (at is not None and at > now):
            raise FutureInstantError
        async with self._uow_factory() as uow:
            fridge = await uow.fridges.get_by_slug(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            if day is not None:
                return DayVisitors(day, await uow.visitors.count(fridge.id, day))
            return DayVisitors(
                (at or now).date(), await uow.visitors.cumulative_count(fridge.id, at)
            )
