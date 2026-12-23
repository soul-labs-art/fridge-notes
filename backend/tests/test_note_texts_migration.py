"""Migration 0007: the single `text` of every stored note becomes a `texts` array, in place.

Run on a scratch database of its own, so the shared test database is never migrated back and forth.
"""

import asyncio
import json
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from app.config import get_settings

COLUMNS_OF_NOTES = "SELECT column_name FROM information_schema.columns WHERE table_name = 'notes'"
BACKEND = Path(__file__).resolve().parents[1]
NOW = datetime(2026, 12, 1, 12, tzinfo=UTC)


def sql(url: str, statement: str, **params: Any) -> list[Any]:
    async def run() -> list[Any]:
        engine = create_async_engine(url, poolclass=NullPool, isolation_level="AUTOCOMMIT")
        try:
            async with engine.connect() as conn:
                result = await conn.execute(text(statement), params)
                return [tuple(row) for row in result] if result.returns_rows else []
        finally:
            await engine.dispose()

    return asyncio.run(run())


def loaded(value: Any) -> Any:
    return json.loads(value) if isinstance(value, str) else value


@pytest.fixture
def scratch_url(database_url: str) -> Iterator[str]:
    name = f"t17_{uuid4().hex[:10]}"
    base = make_url(database_url)
    sql(base.render_as_string(hide_password=False), f'CREATE DATABASE "{name}"')
    try:
        yield base.set(database=name).render_as_string(hide_password=False)
    finally:
        sql(base.render_as_string(hide_password=False), f'DROP DATABASE "{name}" WITH (FORCE)')


def insert_old_note(url: str, fridge_id: Any, stored_text: dict[str, Any] | None) -> str:
    note_id = str(uuid4())
    sql(
        url,
        "INSERT INTO notes (id, fridge_id, text, paper, paper_shape, x, y, rotation, drawing, "
        "stickers, author_hash, status, report_count, created_at, expires_at) "
        "VALUES (:id, :fridge, CAST(:text AS jsonb), 'yellow', 'square', 0.5, 0.5, 0, "
        "CAST('{\"strokes\":[],\"shapes\":[]}' AS jsonb), CAST('[]' AS jsonb), NULL, "
        "CAST('visible' AS note_status), 0, CAST(:now AS timestamptz), "
        "CAST(:now AS timestamptz) + interval '7 days')",
        id=note_id,
        fridge=fridge_id,
        text=None if stored_text is None else json.dumps(stored_text),
        now=NOW,
    )
    return note_id


def test_upgrade_turns_text_into_texts_with_rotation_0_and_downgrade_keeps_the_first_box(
    scratch_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DATABASE_URL", scratch_url)
    monkeypatch.setenv("IP_HASH_SECRET", "a-long-enough-secret-value")
    get_settings.cache_clear()
    # No ini file: env.py would otherwise reconfigure (and silence) the loggers of the whole run.
    config = Config()
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    try:
        command.upgrade(config, "0006_note_likes")
        fridge_id = sql(scratch_url, "SELECT id FROM fridges WHERE slug = 'global'")[0][0]
        plain = {"body": "Hi!", "x": 0.25, "y": 0.5, "color": "red", "font": "caveat"}
        sized = {"body": "Más grande", "x": 0.75, "y": 0.125, "color": "blue", "font": "gaegu"}
        sized["size"] = 40
        with_text = insert_old_note(scratch_url, fridge_id, plain)
        with_size = insert_old_note(scratch_url, fridge_id, sized)
        without = insert_old_note(scratch_url, fridge_id, None)

        command.upgrade(config, "0007_note_texts")

        rows = {str(r[0]): loaded(r[1]) for r in sql(scratch_url, "SELECT id, texts FROM notes")}
        assert rows == {
            with_text: [plain | {"rotation": 0}],
            with_size: [sized | {"rotation": 0}],
            without: [],
        }
        columns = {
            r[0]
            for r in sql(
                scratch_url,
                COLUMNS_OF_NOTES,
            )
        }
        assert "texts" in columns and "text" not in columns

        # A note with several boxes made on 0007 loses all but the first on the way down.
        several = [
            {
                "body": "Uno",
                "x": 0.25,
                "y": 0.5,
                "rotation": 30.5,
                "color": "red",
                "font": "caveat",
            },
            {"body": "Dos", "x": 0.75, "y": 0.5, "rotation": -90, "color": "blue", "font": "gaegu"},
        ]
        sql(
            scratch_url,
            "UPDATE notes SET texts = CAST(:texts AS jsonb) WHERE id = :id",
            texts=json.dumps(several),
            id=with_text,
        )

        command.downgrade(config, "0006_note_likes")

        old = {str(r[0]): loaded(r[1]) for r in sql(scratch_url, "SELECT id, text FROM notes")}
        assert old == {
            with_text: {k: v for k, v in several[0].items() if k != "rotation"},
            with_size: sized,
            without: None,
        }
        columns = {
            r[0]
            for r in sql(
                scratch_url,
                COLUMNS_OF_NOTES,
            )
        }
        assert "text" in columns and "texts" not in columns

        command.upgrade(config, "head")

        again = {str(r[0]): loaded(r[1]) for r in sql(scratch_url, "SELECT id, texts FROM notes")}
        assert again[with_text] == [several[0] | {"rotation": 0}]
        assert again[without] == []
    finally:
        get_settings.cache_clear()
