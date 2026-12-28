import re
import unicodedata
from datetime import UTC, date, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, Query, Response

from app.api import dependencies
from app.api.errors import ApiError
from app.api.schemas import (
    CalendarDayOut,
    CalendarOut,
    FridgeOut,
    NoteIn,
    NoteOut,
    NotesOut,
    PinnedNoteOut,
    ReportOut,
    StampIn,
    StampsOut,
    VisitorsOut,
)
from app.application.get_calendar import GetCalendar
from app.application.get_fridge import GetFridge
from app.application.get_visitors import GetVisitors
from app.application.list_notes import ListCurrentNotes, ListNotesAsOf
from app.application.pin_note import PinNote
from app.application.report_note import ReportNote, ReportNoteCommand
from app.application.stamp_note import StampNote
from app.application.withdraw_note import WithdrawNote
from app.domain.errors import FutureInstantError

router = APIRouter(
    prefix="/api/fridges",
    tags=["fridges"],
    dependencies=[Depends(dependencies.valid_slug)],  # reads the slug path parameter
)

_MONTH = re.compile(r"([0-9]{4})-(0[1-9]|1[0-2])")
_DAY = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})")


def _parse_at(raw: str) -> datetime:
    """An ISO-8601 instant that names its time zone, as UTC."""
    try:
        if any(unicodedata.category(char) == "Cc" for char in raw):
            raise ValueError("control character")  # fromisoformat stops reading at a NUL
        at = datetime.fromisoformat(raw)
        if at.utcoffset() is None:
            raise ValueError("no time zone")
        return at.astimezone(UTC)
    except (ValueError, OverflowError):  # unparsable, naive, or outside the years UTC can hold
        raise ApiError(422, "invalid_note", field="at") from None


def _parse_tz(raw: str | None) -> ZoneInfo | None:
    """An IANA zone name such as `America/Bogota`; absent stays None, meaning UTC."""
    if raw is None:
        return None
    try:
        return ZoneInfo(raw)
    except (KeyError, ValueError, OSError):  # unknown, malformed, or not a readable zone file
        raise ApiError(422, "invalid_note", field="tz") from None


def _parse_day(raw: str) -> date:
    """`YYYY-MM-DD`, nothing looser."""
    found = _DAY.fullmatch(raw)
    try:
        if found is None:
            raise ValueError("not YYYY-MM-DD")
        return date(int(found[1]), int(found[2]), int(found[3]))
    except ValueError:
        raise ApiError(422, "invalid_note", field="date") from None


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
    response: Response,
    current: Annotated[ListCurrentNotes, Depends(dependencies.list_current_notes)],
    past: Annotated[ListNotesAsOf, Depends(dependencies.list_notes_as_of)],
    identity: dependencies.Identity,
    client_ip: Annotated[str, Depends(dependencies.visitor_ip)],
    at: Annotated[str | None, Query()] = None,
) -> NotesOut:
    if at is None:
        response.headers["Cache-Control"] = "private, no-store"
        view = await current.execute(slug, identity.hash(client_ip))
    else:
        instant = _parse_at(at)
        try:
            view = await past.execute(slug, instant)
        except FutureInstantError:
            raise ApiError(422, "invalid_note", field="at") from None
    return NotesOut(
        at=view.at,
        notes=[NoteOut.from_note(note, view.stamps.get(note.id)) for note in view.notes],
    )


@router.get("/{slug}/calendar")
async def get_calendar(
    slug: str,
    use_case: Annotated[GetCalendar, Depends(dependencies.get_calendar)],
    month: Annotated[str, Query()],
    tz: Annotated[str | None, Query()] = None,
) -> CalendarOut:
    first_day = _parse_month(month)
    zone = _parse_tz(tz)
    try:
        days = await use_case.execute(slug, first_day, zone)
    except FutureInstantError:
        raise ApiError(422, "invalid_note", field="month") from None
    return CalendarOut(
        days=[
            CalendarDayOut(date=day.date, note_count=day.note_count, visitors=day.visitors)
            for day in days
        ]
    )


@router.get("/{slug}/visitors")
async def get_visitors(
    slug: str,
    use_case: Annotated[GetVisitors, Depends(dependencies.get_visitors)],
    on: Annotated[str | None, Query(alias="date")] = None,
    at: Annotated[str | None, Query()] = None,
    tz: Annotated[str | None, Query()] = None,
) -> VisitorsOut:
    if on is not None and at is not None:
        raise ApiError(422, "invalid_note", field="at")
    day = None if on is None else _parse_day(on)
    instant = None if at is None else _parse_at(at)
    zone = _parse_tz(tz)
    try:
        result = await use_case.execute(slug, day, instant, zone)
    except FutureInstantError:
        raise ApiError(422, "invalid_note", field="at" if at is not None else "date") from None
    return VisitorsOut(date=result.date, count=result.count)


@router.post("/{slug}/notes", status_code=201)
async def pin_note(
    slug: str,
    note: NoteIn,
    response: Response,
    use_case: Annotated[PinNote, Depends(dependencies.pin_note)],
    client_ip: Annotated[str, Depends(dependencies.visitor_ip)],
) -> PinnedNoteOut:
    response.headers["Cache-Control"] = "no-store"  # the answer carries the withdrawal key
    return PinnedNoteOut.from_pinned(await use_case.execute(note.to_command(slug, client_ip)))


@router.delete("/{slug}/notes/{note_id}", status_code=204)
async def withdraw_note(
    slug: str,
    note_id: str,
    use_case: Annotated[WithdrawNote, Depends(dependencies.withdraw_note)],
    withdraw_key: Annotated[str | None, Header(alias="X-Withdraw-Key")] = None,
) -> Response:
    await use_case.execute(slug, note_id, withdraw_key)
    return Response(status_code=204)


@router.put("/{slug}/notes/{note_id}/stamp")
async def place_stamp(
    slug: str,
    note_id: str,
    stamp: StampIn,
    use_case: Annotated[StampNote, Depends(dependencies.stamp_note)],
    client_ip: Annotated[str, Depends(dependencies.visitor_ip)],
    at: Annotated[str | None, Query()] = None,
) -> StampsOut:
    if at is not None:
        raise ApiError(409, "past_view_read_only")
    return StampsOut.from_view(await use_case.place(slug, note_id, client_ip, stamp.to_stamp()))


@router.delete("/{slug}/notes/{note_id}/stamp")
async def remove_stamp(
    slug: str,
    note_id: str,
    use_case: Annotated[StampNote, Depends(dependencies.stamp_note)],
    client_ip: Annotated[str, Depends(dependencies.visitor_ip)],
    at: Annotated[str | None, Query()] = None,
) -> StampsOut:
    if at is not None:
        raise ApiError(409, "past_view_read_only")
    return StampsOut.from_view(await use_case.remove(slug, note_id, client_ip))


@router.post("/{slug}/notes/{note_id}/reports", status_code=202)
async def report_note(
    slug: str,
    note_id: str,
    use_case: Annotated[ReportNote, Depends(dependencies.report_note)],
    client_ip: Annotated[str, Depends(dependencies.visitor_ip)],
) -> ReportOut:
    result = await use_case.execute(ReportNoteCommand(slug, note_id, client_ip))
    return ReportOut(hidden=result.hidden)
