from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal
from uuid import UUID

from app.domain.entities import Note


@dataclass(frozen=True)
class NotePinned:
    note: Note


@dataclass(frozen=True)
class NoteFallen:
    note_id: UUID
    fridge_id: UUID
    fell_at: datetime
    reason: Literal["capacity"] = "capacity"


@dataclass(frozen=True)
class NoteHidden:
    note_id: UUID
    fridge_id: UUID


@dataclass(frozen=True)
class NoteWithdrawn:
    """The author took the note down: it is gone from every view, memories included."""

    note_id: UUID
    fridge_id: UUID


@dataclass(frozen=True)
class VisitorsCounted:
    """A new visit raised the fridge's lifetime total."""

    fridge_id: UUID
    day: date
    count: int


@dataclass(frozen=True)
class NoteLikes:
    note_id: UUID
    fridge_id: UUID
    count: int


DomainEvent = NotePinned | NoteFallen | NoteHidden | NoteWithdrawn | NoteLikes | VisitorsCounted
