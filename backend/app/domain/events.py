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
    fell_at: datetime
    reason: Literal["capacity"] = "capacity"


DomainEvent = NotePinned | NoteFallen
