"""Migration 0010 (S2): the likes of 0006 become `heart` stamps, history included, and back.

Run on a scratch database of its own, with likes seeded by hand on the schema of 0009, and read
back through the public API of an app started on that database.
"""

import json
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.exc import IntegrityError
from starlette.testclient import TestClient

from app.config import get_settings
from app.infrastructure.client_identity import HmacClientIdentity
from app.main import create_app
from tests.conftest import IP_HASH_SECRET, make_settings
from tests.test_note_texts_migration import BACKEND, scratch_url, sql  # noqa: F401

# Recent enough that the retention scrub, which the app runs at startup, has not forgotten who.
T0 = (datetime.now(UTC) - timedelta(days=3)).replace(minute=0, second=0, microsecond=0)
HOUR = timedelta(hours=1)
MINUTE = timedelta(minutes=1)
VISITOR_ONE, VISITOR_TWO = "198.51.100.7", "198.51.100.8"


def hash_of(ip: str) -> bytes:
    return HmacClientIdentity(IP_HASH_SECRET.encode()).hash(ip)


def position(like_id: int) -> tuple[float, float]:
    """Where migration 0010 puts the stamp of the like with this id (documented in its header)."""
    golden, plastic = 0.6180339887498949, 0.7548776662466927
    return (
        0.1 + 0.8 * (like_id * golden % 1.0),
        0.1 + 0.8 * (like_id * plastic % 1.0),
    )


def insert_note(url: str, fridge_id: Any) -> str:
    note_id = str(uuid4())
    sql(
        url,
        "INSERT INTO notes (id, fridge_id, texts, paper, paper_shape, x, y, rotation, drawing, "
        "stickers, author_hash, status, report_count, created_at, expires_at) "
        "VALUES (:id, :fridge, CAST('[]' AS jsonb), 'yellow', 'square', 0.5, 0.5, 0, "
        "CAST(:drawing AS jsonb), CAST('[]' AS jsonb), NULL, "
        "CAST('visible' AS note_status), 0, :created, :expires)",
        drawing=json.dumps({"strokes": [], "shapes": []}),
        id=note_id,
        fridge=fridge_id,
        created=T0,
        expires=T0 + timedelta(days=3650),
    )
    return note_id


def insert_like(
    url: str, note_id: str, liker: bytes | None, created: datetime, removed: datetime | None = None
) -> int:
    (row,) = sql(
        url,
        "INSERT INTO note_likes (note_id, liker_hash, created_at, removed_at) "
        "VALUES (:note, :liker, :created, :removed) RETURNING id",
        note=note_id,
        liker=liker,
        created=created,
        removed=removed,
    )
    return int(row[0])


def stored(url: str, table: str, hash_column: str, extra: str = "") -> list[tuple[Any, ...]]:
    return sql(
        url,
        f"SELECT id, note_id, {hash_column}, created_at, removed_at{extra} "
        f"FROM {table} ORDER BY id",
    )


def index_names(url: str) -> set[str]:
    rows = sql(url, "SELECT indexname FROM pg_indexes WHERE tablename LIKE 'note\\_%'")
    return {row[0] for row in rows}


def test_upgrade_turns_every_like_into_a_heart_stamp_and_downgrade_turns_stamps_into_likes(
    scratch_url: str,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DATABASE_URL", scratch_url)
    monkeypatch.setenv("IP_HASH_SECRET", IP_HASH_SECRET)
    get_settings.cache_clear()
    config = Config()  # no ini file: env.py would otherwise silence the loggers of the whole run
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    one, two = hash_of(VISITOR_ONE), hash_of(VISITOR_TWO)
    try:
        command.upgrade(config, "0009_note_withdraw_key")
        fridge_id = sql(scratch_url, "SELECT id FROM fridges WHERE slug = 'global'")[0][0]
        first, second = insert_note(scratch_url, fridge_id), insert_note(scratch_url, fridge_id)
        active = insert_like(scratch_url, first, one, T0 + 1 * HOUR)
        removed = insert_like(scratch_url, first, two, T0 + 2 * HOUR, T0 + 5 * HOUR)
        forgotten = insert_like(scratch_url, first, None, T0 + 3 * HOUR)
        unliked = insert_like(scratch_url, second, one, T0 + 1 * HOUR, T0 + 2 * HOUR)
        reliked = insert_like(scratch_url, second, one, T0 + 3 * HOUR)
        likes = stored(scratch_url, "note_likes", "liker_hash")
        assert [row[0] for row in likes] == [active, removed, forgotten, unliked, reliked]
        assert "uq_note_likes_active" in index_names(scratch_url)

        command.upgrade(config, "0010_note_stamps")

        stamps = stored(scratch_url, "note_stamps", "stamper_hash", ", stamp, x, y")
        # Who, when and until when stay exactly as they were, so the past stays exact.
        assert [row[:5] for row in stamps] == likes
        assert {row[5] for row in stamps} == {"heart"}
        for row in stamps:
            x, y = position(row[0])
            assert (row[6], row[7]) == pytest.approx((x, y), abs=1e-9)
            assert 0.1 <= row[6] <= 0.9 and 0.1 <= row[7] <= 0.9
        assert len({(row[6], row[7]) for row in stamps}) == len(stamps)
        assert sql(scratch_url, "SELECT to_regclass('note_likes')") == [(None,)]
        names = index_names(scratch_url)
        assert "uq_note_stamps_active" in names and "uq_note_likes_active" not in names
        with pytest.raises(IntegrityError):  # still one active stamp per visitor and note
            insert_duplicate = (
                "INSERT INTO note_stamps (note_id, stamper_hash, created_at, stamp, x, y) "
                "VALUES (:note, :hash, :at, 'star', 0.5, 0.5)"
            )
            sql(scratch_url, insert_duplicate, note=first, hash=one, at=T0 + 9 * HOUR)

        app = create_app(make_settings(scratch_url, trusted_proxy_hops=1))
        with TestClient(app) as client:

            def notes(at: datetime | None = None, who: str | None = None) -> dict[str, Any]:
                response = client.get(
                    "/api/fridges/global/notes",
                    params={} if at is None else {"at": at.isoformat()},
                    headers={} if who is None else {"X-Forwarded-For": who},
                )
                assert response.status_code == 200, response.text
                return {n["id"]: n for n in response.json()["notes"]}

            def heart(like_id: int) -> dict[str, Any]:
                x, y = position(like_id)
                return {"stamp": "heart", "x": pytest.approx(x), "y": pytest.approx(y)}

            # Four hours in, the second like was still there; at six it had been taken back.
            during = notes(T0 + 4 * HOUR)
            assert during[first]["stamps"] == [heart(active), heart(removed), heart(forgotten)]
            assert during[second]["stamps"] == [heart(reliked)]
            after = notes(T0 + 6 * HOUR)
            assert after[first]["stamps"] == [heart(active), heart(forgotten)]
            assert after[first]["my_stamp"] is None
            assert notes(T0 + 90 * MINUTE)[second]["stamps"] == [heart(unliked)]
            # Today: the like of a visitor is their stamp, nobody else's.
            mine = notes(who=VISITOR_ONE)
            assert mine[first]["my_stamp"] == heart(active)
            assert mine[second]["my_stamp"] == heart(reliked)
            assert notes(who=VISITOR_TWO)[first]["my_stamp"] is None
            assert notes(who=VISITOR_TWO)[first]["stamps"] == [heart(active), heart(forgotten)]
            # A real stamp placed on 0010 goes down with the others, as a like.
            placed = client.put(
                f"/api/fridges/global/notes/{first}/stamp",
                json={"stamp": "star", "x": 0.5, "y": 0.5},
                headers={"X-Forwarded-For": VISITOR_TWO},
            )
            assert placed.status_code == 200, placed.text
        stamps = stored(scratch_url, "note_stamps", "stamper_hash", ", stamp, x, y")
        assert len(stamps) == 6 and stamps[-1][5] == "star"

        command.downgrade(config, "0009_note_withdraw_key")

        back = stored(scratch_url, "note_likes", "liker_hash")
        assert back == [row[:5] for row in stamps]
        columns = sql(
            scratch_url,
            "SELECT column_name FROM information_schema.columns WHERE table_name = 'note_likes'",
        )
        assert {c[0] for c in columns} == {
            "id",
            "note_id",
            "liker_hash",
            "created_at",
            "removed_at",
        }
        assert sql(scratch_url, "SELECT to_regclass('note_stamps')") == [(None,)]
        names = index_names(scratch_url)
        assert "uq_note_likes_active" in names and "uq_note_stamps_active" not in names

        command.upgrade(config, "head")

        again = stored(scratch_url, "note_stamps", "stamper_hash", ", stamp, x, y")
        assert [row[:5] for row in again] == [row[:5] for row in stamps]
        # The same ids give the same positions, and every like is a heart again, the star too.
        assert [row[6:] for row in again[:5]] == [row[6:] for row in stamps[:5]]
        assert again[5][6:] == pytest.approx(position(again[5][0]), abs=1e-9)
        assert {row[5] for row in again} == {"heart"}
    finally:
        get_settings.cache_clear()
