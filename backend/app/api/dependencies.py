from typing import Annotated, cast

from fastapi import Depends, Request

from app.application.get_fridge import GetFridge
from app.application.list_notes import ListCurrentNotes
from app.application.pin_note import PinNote
from app.domain.ports import EventBus, UnitOfWorkFactory


def _uow_factory(request: Request) -> UnitOfWorkFactory:
    return cast(UnitOfWorkFactory, request.app.state.uow_factory)


def _event_bus(request: Request) -> EventBus:
    return cast(EventBus, request.app.state.event_bus)


UowFactory = Annotated[UnitOfWorkFactory, Depends(_uow_factory)]
Events = Annotated[EventBus, Depends(_event_bus)]


def pin_note(uow_factory: UowFactory, events: Events) -> PinNote:
    return PinNote(uow_factory, events)


def get_fridge(uow_factory: UowFactory) -> GetFridge:
    return GetFridge(uow_factory)


def list_current_notes(uow_factory: UowFactory) -> ListCurrentNotes:
    return ListCurrentNotes(uow_factory)
