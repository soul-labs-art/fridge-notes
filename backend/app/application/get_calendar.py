import calendar
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from app.domain.errors import FridgeNotFoundError, FutureInstantError
from app.domain.ports import UnitOfWorkFactory


@dataclass(frozen=True)
class CalendarDay:
    date: date
    note_count: int
    visitors: int


class GetCalendar:
    """Every UTC day of a month, up to today, with the notes pinned that day."""

    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, slug: str, month: date) -> list[CalendarDay]:
        """`month` is the first day of the month."""
        today = datetime.now(UTC).date()
        if month > today:
            raise FutureInstantError
        last = min(month.replace(day=calendar.monthrange(month.year, month.month)[1]), today)
        start = datetime(month.year, month.month, 1, tzinfo=UTC)
        end = datetime(last.year, last.month, last.day, tzinfo=UTC) + timedelta(days=1)
        async with self._uow_factory() as uow:
            fridge = await uow.fridges.get_by_slug(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            counts = await uow.notes.count_pinned_per_day(fridge.id, start, end)
        # Visitors per day arrive with T11; the field is part of the contract already.
        return [
            CalendarDay(day, counts.get(day, 0), visitors=0)
            for day in (month + timedelta(days=n) for n in range(last.day))
        ]
