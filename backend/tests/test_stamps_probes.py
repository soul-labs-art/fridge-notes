"""Probes from the independent verifier of T3 (S2): stamps replace likes and never rank notes.

They look for what the stamp contract promises, from outside: a rejected write changes nothing, a
stamp never turns into a count or a popularity signal, a crowd of visitors never leaves two active
stamps on a note, the old rate-limit setting still works, and migration 0010 round-trips likes.
"""

import asyncio
import hashlib
import random
import re
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.config import Settings, get_settings
from app.domain.catalog import STAMPS
from tests.conftest import IP_HASH_SECRET, BuildClient, MakeFridge
from tests.test_note_texts_migration import BACKEND, scratch_url, sql  # noqa: F401
from tests.test_stamps import mark, pin, put, remove, root, view, visitor
from tests.test_stamps_migration import HOUR, T0, hash_of, insert_like, insert_note, stored

POPULARITY = re.compile(
    r"like|count|total|popular|rank|score|trend|hot|top|votes|reactions", re.IGNORECASE
)


async def dump(engine: AsyncEngine) -> str:
    """A digest of every stamp row: a rejected write must leave it as it was."""
    async with engine.connect() as conn:
        rows = await conn.execute(text("SELECT * FROM note_stamps ORDER BY id"))
        return hashlib.sha256(repr([tuple(row) for row in rows]).encode()).hexdigest()


RAW_BODIES = [
    b'{"stamp":"heart","x":NaN,"y":0.5}',
    b'{"stamp":"heart","x":true,"y":0.5}',
    b'{"stamp":"heart","x":1.0000000001,"y":0.5}',
    b'{"stamp":"heart ","x":0.5,"y":0.5}',
    b'{"stamp":"d2-heart","x":0.5,"y":0.5}',
    b'{"stamp":"heart","x":0.5,"y":0.5,"count":3}',
    b'[{"stamp":"heart","x":0.5,"y":0.5}]',
    b"null",
    b"",
    b"{",
]


@pytest.mark.parametrize("raw", RAW_BODIES)
async def test_rejected_bodies_leave_storage_byte_identical(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, raw: bytes
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)
    assert (await put(client, fridge, note, 2, mark("star", 0.2, 0.3))).status_code == 200
    state, listing = await dump(engine), await view(client, fridge, 2)

    for who in (2, 3):  # one who already holds a stamp, one who does not
        response = await client.put(
            f"{root(fridge)}/notes/{note['id']}/stamp",
            content=raw,
            headers={**visitor(who), "content-type": "application/json"},
        )
        assert response.status_code == 422, (raw, response.text)

    assert await dump(engine) == state
    assert await view(client, fridge, 2) == listing


async def test_stamping_changes_nothing_but_stamps_and_never_shows_a_count(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    base = root(fridge)
    popular, plain = await pin(client, fridge), await pin(client, fridge, 2)

    async def notes() -> list[dict[str, Any]]:
        listing = await client.get(f"{base}/notes", headers=visitor(60))
        shown: list[dict[str, Any]] = listing.json()["notes"]
        return shown

    before = {note["id"]: note for note in await notes()}
    for n in range(10, 22):
        placed = await put(client, fridge, popular, n, mark(STAMPS[n % 8], 0.5, 0.5))
        assert placed.status_code == 200

    after = await notes()
    assert [note["id"] for note in after] == [popular["id"], plain["id"]]  # order never follows it
    for note in after:
        untouched = {key: value for key, value in note.items() if key != "stamps"}
        assert untouched == {k: v for k, v in before[note["id"]].items() if k != "stamps"}
    assert [len(note["stamps"]) for note in after] == [5, 0]
    assert not [key for note in after for key in note if POPULARITY.search(key)]


async def test_parallel_put_delete_over_three_workers_leave_one_active_stamp(
    build_client: BuildClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    apps = [await build_client(trusted_proxy_hops=1, stamps_per_hour=10_000) for _ in range(3)]
    notes = [await pin(apps[0], fridge, author) for author in (1, 2)]
    rng = random.Random(7)
    jobs = [
        remove(rng.choice(apps), fridge, rng.choice(notes), rng.randint(2, 6))
        if rng.random() < 0.35
        else put(
            rng.choice(apps),
            fridge,
            rng.choice(notes),
            rng.randint(2, 6),
            mark(rng.choice(STAMPS), rng.random(), rng.random()),
        )
        for _ in range(240)
    ]

    assert {response.status_code for response in await asyncio.gather(*jobs)} == {200}

    async with engine.connect() as conn:
        duplicates = (
            await conn.execute(
                text(
                    "SELECT 1 FROM note_stamps WHERE removed_at IS NULL "
                    "GROUP BY note_id, stamper_hash HAVING count(*) > 1"
                )
            )
        ).all()
    assert duplicates == []


def test_likes_per_hour_still_configures_the_stamp_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LIKES_PER_HOUR", "7")
    base: dict[str, Any] = {
        "database_url": "postgresql+asyncpg://x/y",
        "ip_hash_secret": IP_HASH_SECRET,
    }
    assert Settings(**base).stamps_per_hour == 7

    monkeypatch.setenv("STAMPS_PER_HOUR", "9")
    assert Settings(**base).stamps_per_hour == 9


def test_migration_round_trips_300_likes_deterministically(
    scratch_url: str,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DATABASE_URL", scratch_url)
    monkeypatch.setenv("IP_HASH_SECRET", IP_HASH_SECRET)
    get_settings.cache_clear()
    config = Config()  # no ini file: env.py would otherwise silence the loggers of the whole run
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    try:
        command.upgrade(config, "0009_note_withdraw_key")
        fridge_id = sql(scratch_url, "SELECT id FROM fridges WHERE slug = 'global'")[0][0]
        note = insert_note(scratch_url, fridge_id)
        for i in range(300):
            insert_like(
                scratch_url,
                note,
                hash_of(f"203.0.113.{i % 250}") if i < 250 else None,
                T0 + i * HOUR / 100,
                None if i % 3 else T0 + 400 * HOUR,
            )
        likes = stored(scratch_url, "note_likes", "liker_hash")

        command.upgrade(config, "0010_note_stamps")
        first = stored(scratch_url, "note_stamps", "stamper_hash", ", stamp, x, y")
        assert [row[:5] for row in first] == likes
        assert {row[5] for row in first} == {"heart"}
        assert all(0 <= row[6] <= 1 and 0 <= row[7] <= 1 for row in first)
        assert len({(row[6], row[7]) for row in first}) == len(first)

        command.downgrade(config, "0009_note_withdraw_key")
        assert stored(scratch_url, "note_likes", "liker_hash") == likes

        command.upgrade(config, "0010_note_stamps")
        assert stored(scratch_url, "note_stamps", "stamper_hash", ", stamp, x, y") == first
    finally:
        get_settings.cache_clear()
