import calendar
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, tzinfo

from app.domain.errors import FridgeNotFoundError, FutureInstantError
from app.domain.ports import UnitOfWorkFactory


@dataclass(frozen=True)
class CalendarDay:
    date: date
    note_count: int
    visitors: int


class GetCalendar:
    """Every day of a month, up to today, with the notes pinned that day. Days are UTC ones
    unless the viewer names a time zone: then the month, the days and today are theirs."""

    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, slug: str, month: date, tz: tzinfo | None = None) -> list[CalendarDay]:
        """`month` is the first day of the month."""
        today = datetime.now(tz or UTC).date()
        if month > today:
            raise FutureInstantError
        last = min(month.replace(day=calendar.monthrange(month.year, month.month)[1]), today)
        async with self._uow_factory() as uow:
            fridge = await uow.fridges.get_by_slug(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            counts = await uow.notes.count_pinned_per_day(fridge.id, month, last, tz or UTC)
            visitors = await uow.visitors.counts(fridge.id, month, last, tz)
        return [
            CalendarDay(day, counts.get(day, 0), visitors.get(day, 0))
            for day in (month + timedelta(days=n) for n in range(last.day))
        ]
