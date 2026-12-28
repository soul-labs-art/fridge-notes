from datetime import UTC, datetime
from typing import Any, cast

from sqlalchemy import delete, func, select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.entities import ScrubCounts
from app.infrastructure.models import FridgeVisitRow, NoteReportRow, NoteRow, NoteStampRow

# Every worker runs the scrub; the one holding this PostgreSQL advisory lock is the only one at it.
RETENTION_LOCK_KEY = 0x6672_6964_6765_0001


class PgRetentionStore:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def scrub(self, cutoff: datetime) -> ScrubCounts | None:
        async with self._session_factory() as session:
            # Held until this transaction ends, so a crashed worker can never keep it.
            if not await session.scalar(select(func.pg_try_advisory_xact_lock(RETENTION_LOCK_KEY))):
                return None
            # Both statements are idempotent: a row that was already scrubbed no longer matches.
            authors = cast(
                CursorResult[Any],
                await session.execute(
                    update(NoteRow)
                    .where(NoteRow.author_hash.is_not(None), NoteRow.created_at < cutoff)
                    .values(author_hash=None)
                ),
            )
            reports = cast(
                CursorResult[Any],
                await session.execute(
                    delete(NoteReportRow).where(NoteReportRow.created_at < cutoff)
                ),
            )
            # A day is kept until it is wholly older than the period: never scrubbed early.
            visits = cast(
                CursorResult[Any],
                await session.execute(
                    delete(FridgeVisitRow).where(FridgeVisitRow.day < cutoff.astimezone(UTC).date())
                ),
            )
            stamps = cast(
                CursorResult[Any],
                await session.execute(
                    update(NoteStampRow)
                    .where(
                        NoteStampRow.stamper_hash.is_not(None),
                        func.coalesce(NoteStampRow.removed_at, NoteStampRow.created_at) < cutoff,
                    )
                    .values(stamper_hash=None)
                ),
            )
            await session.commit()
        return ScrubCounts(authors.rowcount, reports.rowcount, visits.rowcount, stamps.rowcount)
