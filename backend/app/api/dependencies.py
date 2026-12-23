from typing import Annotated, cast

from fastapi import Depends, Request

from app.api.client_ip import client_ip
from app.application.get_fridge import GetFridge
from app.application.list_notes import ListCurrentNotes
from app.application.pin_note import PinNote
from app.application.report_note import ReportNote
from app.domain.ports import (
    ClientIdentity,
    EventBus,
    RateLimiter,
    TextFilter,
    UnitOfWorkFactory,
)


def _uow_factory(request: Request) -> UnitOfWorkFactory:
    return cast(UnitOfWorkFactory, request.app.state.uow_factory)


def _event_bus(request: Request) -> EventBus:
    return cast(EventBus, request.app.state.event_bus)


def _client_identity(request: Request) -> ClientIdentity:
    return cast(ClientIdentity, request.app.state.client_identity)


def _text_filter(request: Request) -> TextFilter:
    return cast(TextFilter, request.app.state.text_filter)


UowFactory = Annotated[UnitOfWorkFactory, Depends(_uow_factory)]
Events = Annotated[EventBus, Depends(_event_bus)]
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
    events: Events,
    identity: Identity,
    rate_limiter: NoteRateLimiter,
    text_filter: Filter,
) -> PinNote:
    return PinNote(uow_factory, events, identity, rate_limiter, text_filter)


def report_note(
    uow_factory: UowFactory,
    events: Events,
    identity: Identity,
    rate_limiter: ReportRateLimiter,
) -> ReportNote:
    return ReportNote(uow_factory, events, identity, rate_limiter)


def get_fridge(uow_factory: UowFactory) -> GetFridge:
    return GetFridge(uow_factory)


def list_current_notes(uow_factory: UowFactory) -> ListCurrentNotes:
    return ListCurrentNotes(uow_factory)
