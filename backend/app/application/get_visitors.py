from datetime import UTC, date, datetime, tzinfo

from app.domain.entities import DayVisitors
from app.domain.errors import FridgeNotFoundError, FutureInstantError
from app.domain.ports import UnitOfWorkFactory


class GetVisitors:
    """Lifetime visits, optionally at a past instant or for a single day. Days are UTC ones
    unless the viewer names a time zone."""

    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(
        self, slug: str, day: date | None, at: datetime | None, tz: tzinfo | None = None
    ) -> DayVisitors:
        now = datetime.now(UTC)
        zone = tz or UTC
        if (day is not None and day > now.astimezone(zone).date()) or (at is not None and at > now):
            raise FutureInstantError
        async with self._uow_factory() as uow:
            fridge = await uow.fridges.get_by_slug(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            if day is not None:
                if tz is None:
                    return DayVisitors(day, await uow.visitors.count(fridge.id, day))
                counts = await uow.visitors.counts(fridge.id, day, day, tz)
                return DayVisitors(day, counts.get(day, 0))
            return DayVisitors(
                (at or now).astimezone(zone).date(),
                await uow.visitors.cumulative_count(fridge.id, at),
            )
