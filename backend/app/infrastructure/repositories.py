from collections import Counter
from collections.abc import Sequence
from dataclasses import replace
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, and_, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import catalog
from app.domain.entities import (
    PUBLIC_STATUSES,
    Fridge,
    Note,
    NoteStatus,
    Stamp,
    StampView,
    VisitOutcome,
)
from app.infrastructure.models import (
    FridgeRow,
    FridgeVisitLifetimeTotalRow,
    FridgeVisitorTotalRow,
    FridgeVisitRow,
    FridgeVisitTimeRow,
    NoteReportRow,
    NoteRow,
    NoteStampRow,
)

# Migration 0005 credits a day known only by its total at the last microsecond of its UTC day.
_LEGACY_VISIT_TIME = time(23, 59, 59, 999999)


def _utc_range(first: date, last: date) -> tuple[datetime, datetime]:
    """UTC instants that hold every instant of the days first..last in any time zone: offsets
    stay under a day."""
    day = timedelta(days=1)
    start = max(datetime.combine(first, time.min, UTC), datetime.min.replace(tzinfo=UTC) + day)
    return start - day, datetime.combine(last, time.min, UTC) + 2 * day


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
        self, fridge_id: UUID, first: date, last: date, tz: tzinfo
    ) -> dict[date, int]:
        # Days are cut here, with the same zone rules that name the calendar's days, not in SQL.
        start, end = _utc_range(first, last)
        created = await self._session.scalars(
            select(NoteRow.created_at).where(
                NoteRow.fridge_id == fridge_id,
                _publicly_shown(),
                NoteRow.created_at >= start,
                NoteRow.created_at < end,
            )
        )
        per_day = Counter(at.astimezone(tz).date() for at in created)
        return {day: count for day, count in per_day.items() if first <= day <= last}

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
        # The stamps would go with the note (ON DELETE CASCADE); the reports have no cascade.
        await self._session.execute(delete(NoteStampRow).where(NoteStampRow.note_id == note_id))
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


class SqlAlchemyStampRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def views(
        self,
        note_ids: Sequence[UUID],
        *,
        stamper_hash: bytes | None = None,
        at: datetime | None = None,
    ) -> dict[UUID, StampView]:
        if not note_ids:
            return {}
        active = NoteStampRow.removed_at.is_(None)
        on_the_note = (
            active
            if at is None
            else and_(NoteStampRow.created_at <= at, or_(active, NoteStampRow.removed_at > at))
        )
        # Newest first within each note; only the first few are shown.
        newest = (
            func.row_number()
            .over(
                partition_by=NoteStampRow.note_id,
                order_by=(NoteStampRow.created_at.desc(), NoteStampRow.id.desc()),
            )
            .label("newest")
        )
        ranked = (
            select(NoteStampRow.note_id, NoteStampRow.stamp, NoteStampRow.x, NoteStampRow.y, newest)
            .where(NoteStampRow.note_id.in_(note_ids), on_the_note)
            .subquery()
        )
        rows = await self._session.execute(
            select(ranked.c.note_id, ranked.c.stamp, ranked.c.x, ranked.c.y)
            .where(ranked.c.newest <= catalog.STAMPS_SHOWN_MAX)
            .order_by(ranked.c.note_id, ranked.c.newest.desc())
        )
        shown: dict[UUID, list[Stamp]] = {}
        for note_id, stamp, x, y in rows:
            shown.setdefault(note_id, []).append(Stamp(stamp, x, y))
        mine: dict[UUID, Stamp] = {}
        if at is None and stamper_hash is not None:
            own = await self._session.execute(
                select(
                    NoteStampRow.note_id, NoteStampRow.stamp, NoteStampRow.x, NoteStampRow.y
                ).where(
                    NoteStampRow.note_id.in_(note_ids),
                    NoteStampRow.stamper_hash == stamper_hash,
                    active,
                )
            )
            mine = {note_id: Stamp(stamp, x, y) for note_id, stamp, x, y in own}
        return {
            note_id: StampView(tuple(shown.get(note_id, ())), mine.get(note_id))
            for note_id in shown.keys() | mine.keys()
        }

    async def changed_since(
        self, fridge_id: UUID, stamper_hash: bytes, since: datetime
    ) -> list[datetime]:
        # Moving a stamp closes one row and opens another at the same instant: one change.
        changed: set[datetime] = set()
        for timestamp in (NoteStampRow.created_at, NoteStampRow.removed_at):
            rows = await self._session.scalars(
                select(timestamp)
                .join(NoteRow, NoteRow.id == NoteStampRow.note_id)
                .where(
                    NoteRow.fridge_id == fridge_id,
                    NoteStampRow.stamper_hash == stamper_hash,
                    timestamp > since,
                )
            )
            changed.update(at for at in rows if at is not None)
        return sorted(changed)

    async def place(self, note_id: UUID, stamper_hash: bytes, stamp: Stamp, at: datetime) -> None:
        await self.remove(note_id, stamper_hash, at)
        await self._session.execute(
            insert(NoteStampRow).values(
                note_id=note_id,
                stamper_hash=stamper_hash,
                stamp=stamp.stamp,
                x=stamp.x,
                y=stamp.y,
                created_at=at,
            )
        )

    async def remove(self, note_id: UUID, stamper_hash: bytes, at: datetime) -> bool:
        removed = await self._session.scalar(
            update(NoteStampRow)
            .where(
                NoteStampRow.note_id == note_id,
                NoteStampRow.stamper_hash == stamper_hash,
                NoteStampRow.removed_at.is_(None),
            )
            .values(removed_at=at)
            .returning(NoteStampRow.id)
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

    async def counts(
        self, fridge_id: UUID, first: date, last: date, tz: tzinfo | None = None
    ) -> dict[date, int]:
        if tz is not None:
            return await self._counts_in_zone(fridge_id, first, last, tz)
        rows = await self._session.execute(
            select(FridgeVisitorTotalRow.day, FridgeVisitorTotalRow.count).where(
                FridgeVisitorTotalRow.fridge_id == fridge_id,
                FridgeVisitorTotalRow.day >= first,
                FridgeVisitorTotalRow.day <= last,
            )
        )
        return {day: count for day, count in rows}

    async def _counts_in_zone(
        self, fridge_id: UUID, first: date, last: date, tz: tzinfo
    ) -> dict[date, int]:
        start, end = _utc_range(first, last)
        rows = await self._session.execute(
            select(FridgeVisitTimeRow.visited_at, FridgeVisitTimeRow.count).where(
                FridgeVisitTimeRow.fridge_id == fridge_id,
                FridgeVisitTimeRow.visited_at >= start,
                FridgeVisitTimeRow.visited_at < end,
            )
        )
        per_day: Counter[date] = Counter()
        for visited_at, count in rows:
            at = visited_at.astimezone(UTC)
            # A legacy total only knows its UTC day: it stays on that stored date.
            day = at.date() if at.time() == _LEGACY_VISIT_TIME else at.astimezone(tz).date()
            if first <= day <= last:
                per_day[day] += count
        return dict(per_day)
