from collections.abc import Callable
from datetime import datetime
from types import TracebackType
from typing import Protocol, Self
from uuid import UUID

from app.domain.entities import Fridge, Note
from app.domain.events import DomainEvent


class FridgeRepository(Protocol):
    async def get_by_slug(self, slug: str) -> Fridge | None: ...

    async def get_by_slug_for_update(self, slug: str) -> Fridge | None:
        """Like get_by_slug, but locks the fridge until the transaction ends."""
        ...


class NoteRepository(Protocol):
    async def add(self, note: Note) -> Note:
        """Insert a note with a storage-assigned z. The caller owns the transaction."""
        ...

    async def get(self, note_id: UUID) -> Note | None:
        """Retrieve a stored note by identity, irrespective of its fridge visibility."""
        ...

    async def count_visible(self, fridge_id: UUID, now: datetime) -> int:
        """Count the notes of a fridge that are visible and not yet expired at now."""
        ...

    async def list_visible(self, fridge_id: UUID, now: datetime) -> list[Note]:
        """The visible, non-expired notes of a fridge ordered by z ascending."""
        ...

    async def oldest_visible_ids(self, fridge_id: UUID, now: datetime, limit: int) -> list[UUID]:
        """Ids of the oldest visible, non-expired notes (lowest z first)."""
        ...

    async def mark_fallen(self, note_ids: list[UUID], fell_at: datetime) -> None: ...


class UnitOfWork(Protocol):
    """One transaction: leaving the block without commit() rolls everything back."""

    fridges: FridgeRepository
    notes: NoteRepository

    async def __aenter__(self) -> Self: ...

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None: ...

    async def commit(self) -> None: ...


UnitOfWorkFactory = Callable[[], UnitOfWork]


class EventBus(Protocol):
    async def publish(self, event: DomainEvent) -> None: ...
