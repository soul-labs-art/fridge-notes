"""T10 (S17, L22, L27): who pinned and who reported is forgotten after 30 days; notes never are.

The scrub has no HTTP interface, so it is driven through its use case on real PostgreSQL; the last
tests start the app to prove the job runs at startup and then periodically.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.application.scrub_retention import ScrubRetention
from app.domain.entities import ScrubCounts
from app.infrastructure.periodic_job import PeriodicJob
from app.infrastructure.retention_store import RETENTION_LOCK_KEY, PgRetentionStore
from tests.conftest import BuildClient, FridgeFixture, MakeFridge
from tests.test_abuse_guards_api import IP_A, IP_B, hash_of
from tests.test_notes_api import insert_note
from tests.test_reports_api import reports_of, seed_report

DAY = timedelta(days=1)
PERIOD = 30 * DAY
CONTENT = (
    "id, fridge_id, texts, paper, paper_shape, x, y, rotation, drawing, stickers, status, "
    "report_count, created_at, expires_at, fell_at, z"
)

Scrub = Callable[[], Awaitable[ScrubCounts | None]]


@pytest.fixture
async def scrub(engine: AsyncEngine) -> Scrub:
    use_case = ScrubRetention(PgRetentionStore(async_sessionmaker(engine)), PERIOD)
    return use_case.execute


async def author_hash(engine: AsyncEngine, note_id: str) -> bytes | None:
    async with engine.connect() as conn:
        value = await conn.execute(
            text("SELECT author_hash FROM notes WHERE id = :id"), {"id": note_id}
        )
        return value.scalar_one()  # type: ignore[no-any-return]


async def snapshot(engine: AsyncEngine, fridge: FridgeFixture) -> list[Any]:
    async with engine.connect() as conn:
        result = await conn.execute(
            text(f"SELECT {CONTENT} FROM notes WHERE fridge_id = :id ORDER BY z"),
            {"id": fridge.id},
        )
        return [tuple(row) for row in result]


async def eventually(condition: Callable[[], Awaitable[bool]]) -> None:
    async with asyncio.timeout(10):
        while True:
            if await condition():
                return
            await asyncio.sleep(0.05)


async def test_only_notes_older_than_the_period_lose_their_author_hash(
    engine: AsyncEngine, make_fridge: MakeFridge, scrub: Scrub
) -> None:
    fridge = await make_fridge()
    now = datetime.now(UTC)
    old = await insert_note(
        engine, fridge, created_at=now - PERIOD - timedelta(hours=1), author_hash=hash_of(IP_A)
    )
    old_hidden = await insert_note(
        engine, fridge, status="hidden", created_at=now - 90 * DAY, author_hash=hash_of(IP_A)
    )
    old_fallen = await insert_note(
        engine,
        fridge,
        status="fallen",
        created_at=now - 40 * DAY,
        fell_at=now - 39 * DAY,
        author_hash=hash_of(IP_B),
    )
    already_forgotten = await insert_note(engine, fridge, created_at=now - 60 * DAY)
    recent = await insert_note(
        engine, fridge, created_at=now - PERIOD + timedelta(hours=1), author_hash=hash_of(IP_A)
    )
    today = await insert_note(engine, fridge, author_hash=hash_of(IP_B))
    before = await snapshot(engine, fridge)

    counts = await scrub()

    assert counts == ScrubCounts(authors_cleared=3, reports_deleted=0)
    for note_id in (old, old_hidden, old_fallen, already_forgotten):
        assert await author_hash(engine, note_id) is None
    assert await author_hash(engine, recent) == hash_of(IP_A)
    assert await author_hash(engine, today) == hash_of(IP_B)
    # Notes are never deleted and nothing but the author hash changes.
    assert await snapshot(engine, fridge) == before


async def test_only_reports_older_than_the_period_are_deleted_and_counts_stay(
    engine: AsyncEngine, make_fridge: MakeFridge, scrub: Scrub
) -> None:
    fridge = await make_fridge()
    now = datetime.now(UTC)
    old_note = await insert_note(engine, fridge, status="hidden", created_at=now - 35 * DAY)
    fresh_note = await insert_note(engine, fridge)
    third_note = await insert_note(engine, fridge, created_at=now - 20 * DAY)
    just_over = int((PERIOD + timedelta(hours=1)).total_seconds())
    just_under = int((PERIOD - timedelta(hours=1)).total_seconds())
    await seed_report(engine, old_note, hash_of(IP_A), just_over)
    await seed_report(engine, old_note, hash_of(IP_B), 40 * 86400)
    await seed_report(engine, fresh_note, hash_of(IP_A), 60)
    await seed_report(engine, third_note, hash_of(IP_A), just_under)
    await seed_report(engine, third_note, hash_of(IP_B), just_over)
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE notes SET report_count = 2 WHERE id IN (:a, :b)"),
            {"a": UUID(old_note), "b": UUID(third_note)},
        )
    before = await snapshot(engine, fridge)

    counts = await scrub()

    assert counts == ScrubCounts(authors_cleared=0, reports_deleted=3)
    assert await reports_of(engine, old_note) == []
    assert await reports_of(engine, fresh_note) == [hash_of(IP_A)]
    assert await reports_of(engine, third_note) == [hash_of(IP_A)]
    # report_count and status stay as they were.
    assert await snapshot(engine, fridge) == before


async def test_a_second_run_changes_nothing(
    engine: AsyncEngine, make_fridge: MakeFridge, scrub: Scrub
) -> None:
    fridge = await make_fridge()
    old = await insert_note(
        engine, fridge, created_at=datetime.now(UTC) - 31 * DAY, author_hash=hash_of(IP_A)
    )
    await seed_report(engine, old, hash_of(IP_B), 31 * 86400)
    await seed_report(engine, old, hash_of(IP_A), 60)
    assert await scrub() == ScrubCounts(authors_cleared=1, reports_deleted=1)
    after_first = await snapshot(engine, fridge)

    assert await scrub() == ScrubCounts(authors_cleared=0, reports_deleted=0)

    assert await snapshot(engine, fridge) == after_first
    assert await author_hash(engine, old) is None
    assert await reports_of(engine, old) == [hash_of(IP_A)]


async def test_a_run_while_another_worker_holds_the_lock_does_nothing(
    engine: AsyncEngine, make_fridge: MakeFridge, scrub: Scrub, caplog: pytest.LogCaptureFixture
) -> None:
    fridge = await make_fridge()
    old = await insert_note(
        engine, fridge, created_at=datetime.now(UTC) - 31 * DAY, author_hash=hash_of(IP_A)
    )
    await seed_report(engine, old, hash_of(IP_B), 31 * 86400)
    caplog.set_level(logging.INFO)
    async with engine.connect() as other_worker:
        await other_worker.execute(
            text("SELECT pg_advisory_lock(:key)"), {"key": RETENTION_LOCK_KEY}
        )
        try:
            skipped = await scrub()

            assert skipped is None
            assert await author_hash(engine, old) == hash_of(IP_A)
            assert await reports_of(engine, old) == [hash_of(IP_B)]
        finally:
            await other_worker.execute(
                text("SELECT pg_advisory_unlock(:key)"), {"key": RETENTION_LOCK_KEY}
            )
    assert "retention scrub skipped: another worker is running it" in caplog.messages

    assert await scrub() == ScrubCounts(authors_cleared=1, reports_deleted=1)


async def lock_is_taken(engine: AsyncEngine) -> bool:
    async with engine.connect() as conn:
        taken = await conn.execute(
            text(
                "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND granted "
                "AND objsubid = 1 AND classid::bigint = :high AND objid::bigint = :low"
            ),
            {"high": RETENTION_LOCK_KEY >> 32, "low": RETENTION_LOCK_KEY & 0xFFFFFFFF},
        )
        return taken.scalar_one() > 0


async def test_two_overlapping_runs_do_not_both_run(
    engine: AsyncEngine, make_fridge: MakeFridge, scrub: Scrub
) -> None:
    fridge = await make_fridge()
    old = await insert_note(
        engine, fridge, created_at=datetime.now(UTC) - 31 * DAY, author_hash=hash_of(IP_A)
    )
    await seed_report(engine, old, hash_of(IP_B), 31 * 86400)
    async with engine.connect() as blocker:
        # The first run holds the lock and waits for this row, so the second one overlaps it.
        await blocker.execute(text("SELECT id FROM notes WHERE id = :id FOR UPDATE"), {"id": old})
        first = asyncio.create_task(scrub())
        await eventually(lambda: lock_is_taken(engine))

        second = await scrub()

        assert second is None
        assert not first.done()
        await blocker.rollback()
    assert await first == ScrubCounts(authors_cleared=1, reports_deleted=1)
    assert await scrub() == ScrubCounts(authors_cleared=0, reports_deleted=0)


async def test_every_run_logs_its_counts_and_never_a_hash_or_ip(
    engine: AsyncEngine,
    make_fridge: MakeFridge,
    scrub: Scrub,
    caplog: pytest.LogCaptureFixture,
) -> None:
    fridge = await make_fridge()
    old = await insert_note(
        engine, fridge, created_at=datetime.now(UTC) - 31 * DAY, author_hash=hash_of(IP_A)
    )
    await seed_report(engine, old, hash_of(IP_B), 31 * 86400)
    caplog.set_level(logging.DEBUG)

    await scrub()
    await scrub()

    assert caplog.messages.count("retention scrub: 1 author hashes cleared, 1 reports deleted") == 1
    assert caplog.messages.count("retention scrub: 0 author hashes cleared, 0 reports deleted") == 1
    assert IP_A not in caplog.text and hash_of(IP_A).hex() not in caplog.text


async def test_the_job_scrubs_at_startup_and_then_periodically(
    build_client: BuildClient, engine: AsyncEngine, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    old = datetime.now(UTC) - 31 * DAY
    at_startup = await insert_note(engine, fridge, created_at=old, author_hash=hash_of(IP_A))

    await build_client(retention_scrub_interval_seconds=1)

    await eventually(lambda: _is_forgotten(engine, at_startup))
    later = await insert_note(engine, fridge, created_at=old, author_hash=hash_of(IP_B))
    await eventually(lambda: _is_forgotten(engine, later))


async def _is_forgotten(engine: AsyncEngine, note_id: str) -> bool:
    return await author_hash(engine, note_id) is None


async def test_the_retention_period_is_a_setting(
    build_client: BuildClient, engine: AsyncEngine, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    now = datetime.now(UTC)
    older = await insert_note(engine, fridge, created_at=now - 2 * DAY, author_hash=hash_of(IP_A))
    younger = await insert_note(
        engine, fridge, created_at=now - timedelta(hours=12), author_hash=hash_of(IP_B)
    )

    await build_client(retention_days=1)

    await eventually(lambda: _is_forgotten(engine, older))
    assert await author_hash(engine, younger) == hash_of(IP_B)


async def test_a_failing_run_is_logged_and_the_job_keeps_running(
    caplog: pytest.LogCaptureFixture,
) -> None:
    runs = 0

    async def flaky() -> None:
        nonlocal runs
        runs += 1
        if runs == 1:
            raise RuntimeError("database went away")

    job = PeriodicJob("retention scrub", flaky, interval=0.05)

    await job.start()
    await eventually(lambda: _at_least(lambda: runs, 3))
    await job.stop()

    assert any(
        record.levelno == logging.ERROR and "retention scrub failed" in record.getMessage()
        for record in caplog.records
    )
    settled = runs
    await asyncio.sleep(0.2)
    assert runs == settled  # stopped


async def _at_least(count: Callable[[], int], expected: int) -> bool:
    return count() >= expected
