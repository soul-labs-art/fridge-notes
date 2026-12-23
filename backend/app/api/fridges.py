import re
from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api import dependencies
from app.api.errors import ApiError
from app.api.schemas import (
    CalendarDayOut,
    CalendarOut,
    FridgeOut,
    NoteIn,
    NoteOut,
    NotesOut,
    ReportOut,
)
from app.application.get_calendar import GetCalendar
from app.application.get_fridge import GetFridge
from app.application.list_notes import ListCurrentNotes, ListNotesAsOf
from app.application.pin_note import PinNote
from app.application.report_note import ReportNote, ReportNoteCommand
from app.domain.errors import FutureInstantError

router = APIRouter(
    prefix="/api/fridges",
    tags=["fridges"],
    dependencies=[Depends(dependencies.valid_slug)],  # reads the slug path parameter
)

_MONTH = re.compile(r"([0-9]{4})-(0[1-9]|1[0-2])")


def _parse_at(raw: str) -> datetime:
    """An ISO-8601 instant that names its time zone, as UTC."""
    try:
        at = datetime.fromisoformat(raw)
        if at.utcoffset() is None:
            raise ValueError("no time zone")
        return at.astimezone(UTC)
    except (ValueError, OverflowError):  # unparsable, naive, or outside the years UTC can hold
        raise ApiError(422, "invalid_note", field="at") from None


def _parse_month(raw: str) -> date:
    """`YYYY-MM` as the first day of that month."""
    found = _MONTH.fullmatch(raw)
    try:
        if found is None:
            raise ValueError("not YYYY-MM")
        return date(int(found[1]), int(found[2]), 1)
    except ValueError:
        raise ApiError(422, "invalid_note", field="month") from None


@router.get("/{slug}")
async def get_fridge(
    slug: str, use_case: Annotated[GetFridge, Depends(dependencies.get_fridge)]
) -> FridgeOut:
    summary = await use_case.execute(slug)
    fridge = summary.fridge
    return FridgeOut(
        slug=fridge.slug,
        name=fridge.name,
        capacity=fridge.capacity,
        note_ttl_seconds=int(fridge.note_ttl.total_seconds()),
        visible_count=summary.visible_count,
    )


@router.get("/{slug}/notes")
async def list_notes(
    slug: str,
    current: Annotated[ListCurrentNotes, Depends(dependencies.list_current_notes)],
    past: Annotated[ListNotesAsOf, Depends(dependencies.list_notes_as_of)],
    at: Annotated[str | None, Query()] = None,
) -> NotesOut:
    if at is None:
        view = await current.execute(slug)
    else:
        instant = _parse_at(at)
        try:
            view = await past.execute(slug, instant)
        except FutureInstantError:
            raise ApiError(422, "invalid_note", field="at") from None
    return NotesOut(at=view.at, notes=[NoteOut.from_note(note) for note in view.notes])


@router.get("/{slug}/calendar")
async def get_calendar(
    slug: str,
    use_case: Annotated[GetCalendar, Depends(dependencies.get_calendar)],
    month: Annotated[str, Query()],
) -> CalendarOut:
    first_day = _parse_month(month)
    try:
        days = await use_case.execute(slug, first_day)
    except FutureInstantError:
        raise ApiError(422, "invalid_note", field="month") from None
    return CalendarOut(
        days=[
            CalendarDayOut(date=day.date, note_count=day.note_count, visitors=day.visitors)
            for day in days
        ]
    )


@router.post("/{slug}/notes", status_code=201)
async def pin_note(
    slug: str,
    note: NoteIn,
    use_case: Annotated[PinNote, Depends(dependencies.pin_note)],
    client_ip: Annotated[str, Depends(dependencies.visitor_ip)],
) -> NoteOut:
    return NoteOut.from_note(await use_case.execute(note.to_command(slug, client_ip)))


@router.post("/{slug}/notes/{note_id}/reports", status_code=202)
async def report_note(
    slug: str,
    note_id: str,
    use_case: Annotated[ReportNote, Depends(dependencies.report_note)],
    client_ip: Annotated[str, Depends(dependencies.visitor_ip)],
) -> ReportOut:
    result = await use_case.execute(ReportNoteCommand(slug, note_id, client_ip))
    return ReportOut(hidden=result.hidden)
