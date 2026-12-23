from dataclasses import dataclass
from datetime import datetime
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


DomainEvent = NotePinned | NoteFallen | NoteHidden
