from collections.abc import Sequence
from dataclasses import replace
from datetime import UTC, date, datetime, time
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, Date, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import PUBLIC_STATUSES, Fridge, LikeStats, Note, NoteStatus, VisitOutcome
from app.infrastructure.models import (
    FridgeRow,
    FridgeVisitLifetimeTotalRow,
    FridgeVisitorTotalRow,
    FridgeVisitRow,
    FridgeVisitTimeRow,
    NoteLikeRow,
    NoteReportRow,
    NoteRow,
)


def _to_fridge(row: FridgeRow) -> Fridge:
    return Fridge(
        id=row.id,
        slug=row.slug,
        name=row.name,
        capacity=row.capacity,
        note_ttl=row.note_ttl,
        report_threshold=row.report_threshold,
        created_at=row.created_at,
    )


def _to_note(row: NoteRow) -> Note:
    return Note(
        id=row.id,
        fridge_id=row.fridge_id,
        texts=row.texts,
        paper=row.paper,
        paper_shape=row.paper_shape,
        x=row.x,
        y=row.y,
        rotation=row.rotation,
        drawing=row.drawing,
        stickers=row.stickers,
        author_hash=row.author_hash,
        status=row.status,
        report_count=row.report_count,
        created_at=row.created_at,
        expires_at=row.expires_at,
        fell_at=row.fell_at,
        z=row.z,
        withdraw_key_hash=row.withdraw_key_hash,
    )


def _visible(fridge_id: UUID, now: datetime) -> list[ColumnElement[bool]]:
    return [
        NoteRow.fridge_id == fridge_id,
        NoteRow.status == NoteStatus.VISIBLE,
        NoteRow.expires_at > now,
    ]


def _publicly_shown() -> ColumnElement[bool]:
    """Notes the memories and the share data may show; every public read of notes uses it."""
    return NoteRow.status.in_(sorted(PUBLIC_STATUSES))


class SqlAlchemyFridgeRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_slug(self, slug: str) -> Fridge | None:
        row = await self._session.scalar(select(FridgeRow).where(FridgeRow.slug == slug))
        return None if row is None else _to_fridge(row)

    async def get_by_slug_for_update(self, slug: str) -> Fridge | None:
        row = await self._session.scalar(
            select(FridgeRow).where(FridgeRow.slug == slug).with_for_update()
        )
        return None if row is None else _to_fridge(row)


class SqlAlchemyNoteRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_public(self, fridge_id: UUID, note_id: UUID) -> Note | None:
        row = await self._session.scalar(
            select(NoteRow).where(
                NoteRow.id == note_id,
                NoteRow.fridge_id == fridge_id,
                _publicly_shown(),
            )
        )
        return None if row is None else _to_note(row)

    async def add(self, note: Note) -> Note:
        row = NoteRow(
            id=note.id,
            fridge_id=note.fridge_id,
            texts=note.texts,
            paper=note.paper,
            paper_shape=note.paper_shape,
            x=note.x,
            y=note.y,
            rotation=note.rotation,
            drawing=note.drawing,
            stickers=note.stickers,
            author_hash=note.author_hash,
            status=note.status,
            report_count=note.report_count,
            created_at=note.created_at,
            expires_at=note.expires_at,
            fell_at=note.fell_at,
            withdraw_key_hash=note.withdraw_key_hash,
        )
        self._session.add(row)
        await self._session.flush()
        return replace(note, z=row.z)

    async def get(self, note_id: UUID) -> Note | None:
        row = await self._session.get(NoteRow, note_id)
        return None if row is None else _to_note(row)

    async def count_visible(self, fridge_id: UUID, now: datetime) -> int:
        count = await self._session.scalar(
            select(func.count()).select_from(NoteRow).where(*_visible(fridge_id, now))
        )
        return count or 0

    async def list_visible(self, fridge_id: UUID, now: datetime) -> list[Note]:
        rows = await self._session.scalars(
            select(NoteRow).where(*_visible(fridge_id, now)).order_by(NoteRow.z)
        )
        return [_to_note(row) for row in rows]

    async def list_as_of(self, fridge_id: UUID, at: datetime) -> list[Note]:
        rows = await self._session.scalars(
            select(NoteRow)
            .where(
                NoteRow.fridge_id == fridge_id,
                _publicly_shown(),
                NoteRow.created_at <= at,
                NoteRow.expires_at > at,
                or_(NoteRow.fell_at.is_(None), NoteRow.fell_at > at),
            )
            .order_by(NoteRow.z)
        )
        return [_to_note(row) for row in rows]

    async def count_pinned_per_day(
        self, fridge_id: UUID, start: datetime, end: datetime
    ) -> dict[date, int]:
        day = func.timezone("UTC", NoteRow.created_at).cast(Date)
        rows = await self._session.execute(
            select(day, func.count())
            .where(
                NoteRow.fridge_id == fridge_id,
                _publicly_shown(),
                NoteRow.created_at >= start,
                NoteRow.created_at < end,
            )
            .group_by(day)
        )
        return {pinned_on: count for pinned_on, count in rows}

    async def oldest_visible_ids(self, fridge_id: UUID, now: datetime, limit: int) -> list[UUID]:
        ids = await self._session.scalars(
            select(NoteRow.id).where(*_visible(fridge_id, now)).order_by(NoteRow.z).limit(limit)
        )
        return list(ids)

    async def mark_fallen(self, note_ids: list[UUID], fell_at: datetime) -> None:
        if note_ids:
            await self._session.execute(
                update(NoteRow)
                .where(NoteRow.id.in_(note_ids))
                .values(status=NoteStatus.FALLEN, fell_at=fell_at)
            )

    async def get_visible(self, fridge_id: UUID, note_id: UUID, now: datetime) -> Note | None:
        row = await self._session.scalar(
            select(NoteRow).where(*_visible(fridge_id, now), NoteRow.id == note_id)
        )
        return None if row is None else _to_note(row)

    async def posted_since(
        self, fridge_id: UUID, author_hash: bytes, since: datetime
    ) -> list[datetime]:
        times = await self._session.scalars(
            select(NoteRow.created_at).where(
                NoteRow.fridge_id == fridge_id,
                NoteRow.author_hash == author_hash,
                NoteRow.created_at > since,
            )
        )
        return list(times)

    async def set_reports(self, note_id: UUID, report_count: int, hidden: bool) -> None:
        values: dict[str, Any] = {"report_count": report_count}
        if hidden:
            values["status"] = NoteStatus.HIDDEN
        await self._session.execute(update(NoteRow).where(NoteRow.id == note_id).values(**values))

    async def delete(self, note_id: UUID) -> None:
        # The likes would go with the note (ON DELETE CASCADE); the reports have no cascade.
        await self._session.execute(delete(NoteLikeRow).where(NoteLikeRow.note_id == note_id))
        await self._session.execute(delete(NoteReportRow).where(NoteReportRow.note_id == note_id))
        await self._session.execute(delete(NoteRow).where(NoteRow.id == note_id))


class SqlAlchemyReportRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def has_reported(self, note_id: UUID, reporter_hash: bytes) -> bool:
        found = await self._session.scalar(
            select(NoteReportRow.note_id).where(
                NoteReportRow.note_id == note_id, NoteReportRow.reporter_hash == reporter_hash
            )
        )
        return found is not None

    async def add(self, note_id: UUID, reporter_hash: bytes, created_at: datetime) -> bool:
        inserted = await self._session.scalar(
            insert(NoteReportRow)
            .values(note_id=note_id, reporter_hash=reporter_hash, created_at=created_at)
            .on_conflict_do_nothing()
            .returning(NoteReportRow.note_id)
        )
        return inserted is not None

    async def count(self, note_id: UUID) -> int:
        count = await self._session.scalar(
            select(func.count()).select_from(NoteReportRow).where(NoteReportRow.note_id == note_id)
        )
        return count or 0

    async def reported_since(
        self, fridge_id: UUID, reporter_hash: bytes, since: datetime
    ) -> list[datetime]:
        times = await self._session.scalars(
            select(NoteReportRow.created_at)
            .join(NoteRow, NoteRow.id == NoteReportRow.note_id)
            .where(
                NoteRow.fridge_id == fridge_id,
                NoteReportRow.reporter_hash == reporter_hash,
                NoteReportRow.created_at > since,
            )
        )
        return list(times)


class SqlAlchemyLikeRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def stats(
        self,
        note_ids: Sequence[UUID],
        *,
        liker_hash: bytes | None = None,
        at: datetime | None = None,
    ) -> dict[UUID, LikeStats]:
        if not note_ids:
            return {}
        active = NoteLikeRow.removed_at.is_(None)
        query = select(
            NoteLikeRow.note_id,
            func.count(),
            func.bool_or(NoteLikeRow.liker_hash == liker_hash),
        ).where(NoteLikeRow.note_id.in_(note_ids))
        if at is None:
            query = query.where(active)
        else:
            query = query.where(
                NoteLikeRow.created_at <= at, or_(active, NoteLikeRow.removed_at > at)
            )
        rows = await self._session.execute(query.group_by(NoteLikeRow.note_id))
        return {
            note_id: LikeStats(count, liker_hash is not None and bool(liked))
            for note_id, count, liked in rows
        }

    async def changed_since(
        self, fridge_id: UUID, liker_hash: bytes, since: datetime
    ) -> list[datetime]:
        changed: list[datetime] = []
        for timestamp in (NoteLikeRow.created_at, NoteLikeRow.removed_at):
            rows = await self._session.scalars(
                select(timestamp)
                .join(NoteRow, NoteRow.id == NoteLikeRow.note_id)
                .where(
                    NoteRow.fridge_id == fridge_id,
                    NoteLikeRow.liker_hash == liker_hash,
                    timestamp > since,
                )
            )
            changed.extend(at for at in rows if at is not None)
        return changed

    async def set_liked(self, note_id: UUID, liker_hash: bytes, at: datetime, liked: bool) -> bool:
        if liked:
            await self._session.execute(
                insert(NoteLikeRow).values(note_id=note_id, liker_hash=liker_hash, created_at=at)
            )
            return True
        removed = await self._session.scalar(
            update(NoteLikeRow)
            .where(
                NoteLikeRow.note_id == note_id,
                NoteLikeRow.liker_hash == liker_hash,
                NoteLikeRow.removed_at.is_(None),
            )
            .values(removed_at=at)
            .returning(NoteLikeRow.id)
        )
        return removed is not None


class SqlAlchemyVisitorRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def record(self, fridge_id: UUID, at: datetime, visitor_hash: bytes) -> VisitOutcome:
        # The total moves only when the visit row was new, in this same transaction. A concurrent
        # transaction inserting the same visitor waits here until this one ends, then does nothing.
        inserted = await self._session.scalar(
            insert(FridgeVisitRow)
            .values(fridge_id=fridge_id, day=at.date(), visitor_hash=visitor_hash)
            .on_conflict_do_nothing()
            .returning(FridgeVisitRow.fridge_id)
        )
        if inserted is None:
            return VisitOutcome(await self.cumulative_count(fridge_id), new=False)
        await self._session.execute(
            insert(FridgeVisitorTotalRow)
            .values(fridge_id=fridge_id, day=at.date(), count=1)
            .on_conflict_do_update(
                index_elements=["fridge_id", "day"],
                set_={"count": FridgeVisitorTotalRow.count + 1},
            )
        )
        await self._session.execute(
            insert(FridgeVisitTimeRow)
            .values(fridge_id=fridge_id, visited_at=at, count=1)
            .on_conflict_do_update(
                index_elements=["fridge_id", "visited_at"],
                set_={"count": FridgeVisitTimeRow.count + 1},
            )
        )
        total = await self._session.scalar(
            insert(FridgeVisitLifetimeTotalRow)
            .values(fridge_id=fridge_id, count=1)
            .on_conflict_do_update(
                index_elements=["fridge_id"],
                set_={"count": FridgeVisitLifetimeTotalRow.count + 1},
            )
            .returning(FridgeVisitLifetimeTotalRow.count)
        )
        assert total is not None
        return VisitOutcome(total, new=True)

    async def count(self, fridge_id: UUID, day: date) -> int:
        count = await self._session.scalar(
            select(FridgeVisitorTotalRow.count).where(
                FridgeVisitorTotalRow.fridge_id == fridge_id, FridgeVisitorTotalRow.day == day
            )
        )
        return count or 0

    async def cumulative_count(self, fridge_id: UUID, at: datetime | None = None) -> int:
        if at is None:
            count = await self._session.scalar(
                select(FridgeVisitLifetimeTotalRow.count).where(
                    FridgeVisitLifetimeTotalRow.fridge_id == fridge_id
                )
            )
            return count or 0

        day = at.date()
        prior_days = select(func.coalesce(func.sum(FridgeVisitorTotalRow.count), 0)).where(
            FridgeVisitorTotalRow.fridge_id == fridge_id, FridgeVisitorTotalRow.day < day
        )
        same_day = select(func.coalesce(func.sum(FridgeVisitTimeRow.count), 0)).where(
            FridgeVisitTimeRow.fridge_id == fridge_id,
            FridgeVisitTimeRow.visited_at >= datetime.combine(day, time.min, UTC),
            FridgeVisitTimeRow.visited_at <= at,
        )
        count = await self._session.scalar(
            select(prior_days.scalar_subquery() + same_day.scalar_subquery())
        )
        return count or 0

    async def counts(self, fridge_id: UUID, first: date, last: date) -> dict[date, int]:
        rows = await self._session.execute(
            select(FridgeVisitorTotalRow.day, FridgeVisitorTotalRow.count).where(
                FridgeVisitorTotalRow.fridge_id == fridge_id,
                FridgeVisitorTotalRow.day >= first,
                FridgeVisitorTotalRow.day <= last,
            )
        )
        return {day: count for day, count in rows}
