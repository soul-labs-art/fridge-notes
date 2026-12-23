from typing import Protocol
from uuid import UUID

from app.domain.entities import Fridge, Note


class FridgeRepository(Protocol):
    async def get_by_slug(self, slug: str) -> Fridge | None: ...


class NoteRepository(Protocol):
    async def add(self, note: Note) -> Note:
        """Insert a note with a storage-assigned z. The caller owns the transaction."""
        ...

    async def get(self, note_id: UUID) -> Note | None:
        """Retrieve a stored note by identity, irrespective of its fridge visibility."""
        ...
