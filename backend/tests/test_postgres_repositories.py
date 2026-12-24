import os
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine


@pytest.fixture
async def session() -> AsyncIterator[AsyncSession]:
    database_url = os.environ.get("TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("TEST_DATABASE_URL must point to an already migrated disposable PostgreSQL DB")

    engine = create_async_engine(database_url)
    try:
        async with AsyncSession(engine) as session:
            yield session
    finally:
        await engine.dispose()


def test_paper_shapes() -> None:
    from app.domain.entities import PaperShape

    assert {shape.value for shape in PaperShape} == {
        "square",
        "heart",
        "flower",
        "star",
        "cloud",
        "circle",
        "rounded",
        "bubble",
        "badge",
    }


async def test_initial_migration_seeds_one_global_fridge(session: AsyncSession) -> None:
    assert (await session.scalars(text("SELECT slug FROM fridges"))).all() == ["global"]

    from app.domain.ports import FridgeRepository
    from app.infrastructure.repositories import SqlAlchemyFridgeRepository

    repository: FridgeRepository = SqlAlchemyFridgeRepository(session)
    fridge = await repository.get_by_slug("global")
    assert fridge is not None
    assert fridge.slug == "global"
    assert fridge.name
    assert fridge.capacity == 150
    assert fridge.note_ttl == timedelta(days=7)
    assert fridge.created_at.tzinfo is not None
    assert await repository.get_by_slug("nonexistent") is None


async def test_note_payload_and_lifecycle_roundtrip(session: AsyncSession) -> None:
    from dataclasses import replace

    from app.domain.entities import Note, NoteStatus, PaperShape
    from app.domain.ports import FridgeRepository, NoteRepository
    from app.infrastructure.repositories import SqlAlchemyFridgeRepository, SqlAlchemyNoteRepository

    fridges: FridgeRepository = SqlAlchemyFridgeRepository(session)
    fridge = await fridges.get_by_slug("global")
    assert fridge is not None
    created_at = datetime(2024, 1, 1, tzinfo=UTC)
    note = Note(
        id=uuid4(),
        fridge_id=fridge.id,
        texts=[
            {
                "body": "Hi!",
                "x": 0.25,
                "y": 0.5,
                "rotation": 0.0,
                "color": "red",
                "font": "caveat",
            }
        ],
        paper="yellow",
        paper_shape=PaperShape.FLOWER,
        x=0.5,
        y=0.25,
        rotation=-6.0,
        drawing={
            "strokes": [{"points": [[0.25, 0.5], [0.5, 0.75]], "color": "blue"}],
            "shapes": [
                {
                    "shape": "star",
                    "x": 0.25,
                    "y": 0.5,
                    "size": 0.25,
                    "rotation": 10.0,
                    "color": "red",
                }
            ],
        },
        stickers=[
            {"id": f"catalog-{i}", "x": 0.5, "y": 0.25, "rotation": 3.0, "scale": 1.0}
            for i in range(12)
        ],
        author_hash=bytes(range(32)),
        status=NoteStatus.VISIBLE,
        report_count=0,
        created_at=created_at,
        expires_at=created_at + fridge.note_ttl,
        fell_at=None,
    )
    retained = replace(
        note,
        id=uuid4(),
        texts=[],
        author_hash=None,
        status=NoteStatus.FALLEN,
        fell_at=created_at + timedelta(days=2),
    )
    notes: NoteRepository = SqlAlchemyNoteRepository(session)
    assert await notes.get(note.id) is None
    saved = await notes.add(note)
    saved_retained = await notes.add(retained)

    assert saved.z is not None
    assert saved_retained.z is not None and saved_retained.z > saved.z
    assert await notes.get(note.id) == replace(note, z=saved.z)
    assert await notes.get(retained.id) == replace(retained, z=saved_retained.z)
