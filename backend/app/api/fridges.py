from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.api import dependencies
from app.api.errors import ApiError
from app.api.schemas import FridgeOut, NoteIn, NoteOut, NotesOut, ReportOut
from app.application.get_fridge import GetFridge
from app.application.list_notes import ListCurrentNotes
from app.application.pin_note import PinNote
from app.application.report_note import ReportNote, ReportNoteCommand
from app.domain.errors import NoteNotFoundError

router = APIRouter(prefix="/api/fridges", tags=["fridges"])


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
    use_case: Annotated[ListCurrentNotes, Depends(dependencies.list_current_notes)],
    at: Annotated[str | None, Query()] = None,
) -> NotesOut:
    if at is not None:
        # The as-of view arrives with T10; never fall back silently to the current view.
        raise ApiError(422, "invalid_note", field="at")
    view = await use_case.execute(slug)
    return NotesOut(at=view.at, notes=[NoteOut.from_note(note) for note in view.notes])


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
    try:
        parsed_id = UUID(note_id)
    except ValueError:
        raise NoteNotFoundError(note_id) from None  # no note can have an id that is no UUID
    result = await use_case.execute(ReportNoteCommand(slug, parsed_id, client_ip))
    return ReportOut(hidden=result.hidden)
