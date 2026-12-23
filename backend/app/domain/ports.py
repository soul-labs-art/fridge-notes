from collections.abc import Callable, Mapping, Sequence
from datetime import date, datetime, timedelta
from types import TracebackType
from typing import Any, Protocol, Self
from uuid import UUID

from app.domain.entities import Fridge, Note, ScrubCounts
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

    async def list_as_of(self, fridge_id: UUID, at: datetime) -> list[Note]:
        """The fridge as it was at the instant `at`, ordered by z ascending: notes pinned by then
        that had not fallen, not expired and are not hidden (hidden notes appear in no view)."""
        ...

    async def count_pinned_per_day(
        self, fridge_id: UUID, start: datetime, end: datetime
    ) -> dict[date, int]:
        """Notes pinned in [start, end) per UTC day, hidden ones excluded; empty days are absent."""
        ...

    async def oldest_visible_ids(self, fridge_id: UUID, now: datetime, limit: int) -> list[UUID]:
        """Ids of the oldest visible, non-expired notes (lowest z first)."""
        ...

    async def mark_fallen(self, note_ids: list[UUID], fell_at: datetime) -> None: ...

    async def get_visible(self, fridge_id: UUID, note_id: UUID, now: datetime) -> Note | None:
        """A note that is on the fridge right now: visible and not expired."""
        ...

    async def posted_since(
        self, fridge_id: UUID, author_hash: bytes, since: datetime
    ) -> list[datetime]:
        """When this author pinned notes since the given instant, whatever their status."""
        ...

    async def set_reports(self, note_id: UUID, report_count: int, hidden: bool) -> None:
        """Store the number of distinct reports and, when hidden, take the note off the fridge."""
        ...


class ReportRepository(Protocol):
    async def has_reported(self, note_id: UUID, reporter_hash: bytes) -> bool: ...

    async def add(self, note_id: UUID, reporter_hash: bytes, created_at: datetime) -> bool:
        """Record a report; False when this reporter already reported the note."""
        ...

    async def count(self, note_id: UUID) -> int: ...

    async def reported_since(
        self, fridge_id: UUID, reporter_hash: bytes, since: datetime
    ) -> list[datetime]:
        """When this reporter reported notes of the fridge since the given instant."""
        ...


class RetentionStore(Protocol):
    """Forgets who pinned and who reported once that is older than the retention period."""

    async def scrub(self, cutoff: datetime) -> ScrubCounts | None:
        """Clear the author hash of notes created before `cutoff` and delete the reports made
        before it; notes and report counts stay. None when another worker is already scrubbing."""
        ...


class EventBus(Protocol):
    async def publish(self, event: DomainEvent) -> None: ...


class UnitOfWork(Protocol):
    """One transaction: leaving the block without commit() rolls everything back."""

    fridges: FridgeRepository
    notes: NoteRepository
    reports: ReportRepository
    events: EventBus
    """Events published here belong to this transaction: they are delivered, in commit order, when
    it commits and never when it rolls back."""

    async def __aenter__(self) -> Self: ...

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None: ...

    async def commit(self) -> None: ...


UnitOfWorkFactory = Callable[[], UnitOfWork]


class LiveSignals(Protocol):
    """Messages to every worker that are never stored (presence, ghost cursors): fire and forget."""

    async def broadcast(self, signal: Mapping[str, Any]) -> None: ...


class ClientIdentity(Protocol):
    """Turns a client IP into a stable pseudonym; the IP itself is never kept."""

    def hash(self, ip: str) -> bytes: ...


class RateLimiter(Protocol):
    """A policy over what a client already did: it holds no state of its own, so every worker
    process reaches the same verdict from the same stored history."""

    @property
    def window(self) -> timedelta:
        """How far back the history has to reach."""
        ...

    def retry_after(self, previous: Sequence[datetime], now: datetime) -> int | None:
        """Seconds to wait before one more action, or None when it is allowed now.

        `previous` holds the times of the client's earlier actions within the window.
        """
        ...


class TextFilter(Protocol):
    def allows(self, text: str) -> bool: ...
