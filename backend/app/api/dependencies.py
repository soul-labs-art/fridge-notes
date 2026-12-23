import re
from typing import Annotated, cast

from fastapi import Depends, Request
from starlette.requests import HTTPConnection

from app.api.client_ip import client_ip
from app.api.realtime import FridgeHub
from app.application.get_calendar import GetCalendar
from app.application.get_fridge import GetFridge
from app.application.list_notes import ListCurrentNotes, ListNotesAsOf
from app.application.pin_note import PinNote
from app.application.report_note import ReportNote
from app.domain.errors import FridgeNotFoundError
from app.domain.ports import (
    ClientIdentity,
    RateLimiter,
    TextFilter,
    UnitOfWorkFactory,
)

_SLUG = re.compile(r"[a-z0-9-]{1,64}")


def valid_slug(slug: str) -> str:
    """The slug of a fridge that can exist; anything else (a NUL, say, which the database cannot
    even be asked about) names no fridge."""
    if not _SLUG.fullmatch(slug):
        raise FridgeNotFoundError(slug)
    return slug


def _uow_factory(connection: HTTPConnection) -> UnitOfWorkFactory:
    return cast(UnitOfWorkFactory, connection.app.state.uow_factory)


def _client_identity(request: Request) -> ClientIdentity:
    return cast(ClientIdentity, request.app.state.client_identity)


def _text_filter(request: Request) -> TextFilter:
    return cast(TextFilter, request.app.state.text_filter)


UowFactory = Annotated[UnitOfWorkFactory, Depends(_uow_factory)]
Identity = Annotated[ClientIdentity, Depends(_client_identity)]
Filter = Annotated[TextFilter, Depends(_text_filter)]


def _note_rate_limiter(request: Request) -> RateLimiter:
    return cast(RateLimiter, request.app.state.note_rate_limiter)


def _report_rate_limiter(request: Request) -> RateLimiter:
    return cast(RateLimiter, request.app.state.report_rate_limiter)


NoteRateLimiter = Annotated[RateLimiter, Depends(_note_rate_limiter)]
ReportRateLimiter = Annotated[RateLimiter, Depends(_report_rate_limiter)]


def visitor_ip(request: Request) -> str:
    return client_ip(request, request.app.state.trusted_proxy_hops)


def pin_note(
    uow_factory: UowFactory,
    identity: Identity,
    rate_limiter: NoteRateLimiter,
    text_filter: Filter,
) -> PinNote:
    return PinNote(uow_factory, identity, rate_limiter, text_filter)


def report_note(
    uow_factory: UowFactory,
    identity: Identity,
    rate_limiter: ReportRateLimiter,
) -> ReportNote:
    return ReportNote(uow_factory, identity, rate_limiter)


def get_fridge(uow_factory: UowFactory) -> GetFridge:
    return GetFridge(uow_factory)


def list_current_notes(uow_factory: UowFactory) -> ListCurrentNotes:
    return ListCurrentNotes(uow_factory)


def list_notes_as_of(uow_factory: UowFactory) -> ListNotesAsOf:
    return ListNotesAsOf(uow_factory)


def get_calendar(uow_factory: UowFactory) -> GetCalendar:
    return GetCalendar(uow_factory)


def hub(connection: HTTPConnection) -> FridgeHub:
    return cast(FridgeHub, connection.app.state.hub)


def allowed_origins(connection: HTTPConnection) -> list[str]:
    return cast(list[str], connection.app.state.cors_origins)
