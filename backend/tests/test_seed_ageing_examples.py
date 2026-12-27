import json
from datetime import datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.api.schemas import NoteIn
from app.domain.entities import PaperShape
from scripts import seed_ageing_examples as seeding
from scripts.seed_ageing_examples import EXAMPLES, SeedError, clear, seed
from tests.conftest import MakeFridge

REAL_NOTE: dict[str, Any] = {
    "paper": "white",
    "paper_shape": "square",
    "x": 0.5,
    "y": 0.5,
    "rotation": 0.0,
    "texts": [
        {"body": "mine", "x": 0.25, "y": 0.5, "rotation": 0.0, "color": "black", "font": "caveat"}
    ],
    "drawing": {"strokes": [], "shapes": []},
    "stickers": [],
}
NOTE_IN_FIELDS = set(NoteIn.model_fields)


def sessions_of(engine: AsyncEngine) -> async_sessionmaker[Any]:
    return async_sessionmaker(engine, expire_on_commit=False)


async def listed(client: AsyncClient, slug: str) -> tuple[datetime, list[dict[str, Any]]]:
    response = await client.get(f"/api/fridges/{slug}/notes")
    assert response.status_code == 200
    body = response.json()
    return datetime.fromisoformat(body["at"]), body["notes"]


async def pin_real_note(client: AsyncClient, slug: str) -> dict[str, Any]:
    response = await client.post(f"/api/fridges/{slug}/notes", json=REAL_NOTE)
    assert response.status_code == 201
    note: dict[str, Any] = response.json()
    return note


async def test_seeds_valid_notes_of_every_age_that_the_public_api_lists(
    engine: AsyncEngine, client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()

    seeded = await seed(sessions_of(engine), fridge.slug)

    at, notes = await listed(client, fridge.slug)
    assert len(seeded) == len(EXAMPLES) >= 12
    assert {note["id"] for note in notes} == {str(note.id) for note in seeded}
    for note in notes:
        # The notes pass the same rules as a note pinned by a visitor.
        NoteIn.model_validate_json(
            json.dumps({key: value for key, value in note.items() if key in NOTE_IN_FIELDS})
        )
        assert datetime.fromisoformat(note["expires_at"]) - datetime.fromisoformat(
            note["created_at"]
        ) == timedelta(days=7)
    ages = sorted(at - datetime.fromisoformat(note["created_at"]) for note in notes)
    assert ages[0] < timedelta(minutes=10)
    assert ages[-1] > timedelta(days=6, hours=20)
    assert {age // timedelta(days=1) for age in ages} == {0, 1, 2, 3, 4, 5, 6}
    shapes = [note["paper_shape"] for note in notes]
    assert shapes.count("square") >= 4
    assert {"heart", "flower", "star", "cloud", "circle"} <= set(shapes)
    assert any(note["stickers"] for note in notes)
    assert any(note["drawing"]["strokes"] or note["drawing"]["shapes"] for note in notes)
    assert len({note["paper"] for note in notes}) >= 4


async def test_seeded_notes_go_on_top_of_the_notes_already_there(
    engine: AsyncEngine, client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    real = await pin_real_note(client, fridge.slug)

    await seed(sessions_of(engine), fridge.slug)

    _, notes = await listed(client, fridge.slug)
    assert len(notes) == len(EXAMPLES) + 1
    assert all(note["z"] > real["z"] for note in notes if note["id"] != real["id"])


async def test_seeding_again_replaces_the_earlier_examples(
    engine: AsyncEngine, client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    sessions = sessions_of(engine)
    first = await seed(sessions, fridge.slug)

    second = await seed(sessions, fridge.slug)

    _, notes = await listed(client, fridge.slug)
    assert {note["id"] for note in notes} == {str(note.id) for note in second}
    assert not {note.id for note in first} & {note.id for note in second}


async def test_clear_removes_only_the_notes_the_script_created(
    engine: AsyncEngine, client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    other = await make_fridge()
    sessions = sessions_of(engine)
    real = await pin_real_note(client, fridge.slug)
    await seed(sessions, other.slug)
    await seed(sessions, fridge.slug)

    removed = await clear(sessions, fridge.slug)

    assert removed == len(EXAMPLES)
    _, notes = await listed(client, fridge.slug)
    assert [note["id"] for note in notes] == [real["id"]]
    assert len((await listed(client, other.slug))[1]) == len(EXAMPLES)
    assert await clear(sessions, fridge.slug) == 0


async def test_clear_also_removes_the_reports_of_the_examples(
    engine: AsyncEngine, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    sessions = sessions_of(engine)
    seeded = await seed(sessions, fridge.slug)
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO note_reports (note_id, reporter_hash, created_at) "
                "VALUES (:id, '\\x01', now())"
            ),
            {"id": seeded[0].id},
        )

    assert await clear(sessions, fridge.slug) == len(EXAMPLES)


async def test_stops_instead_of_evicting_when_the_fridge_would_overflow(
    engine: AsyncEngine, client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge(capacity=len(EXAMPLES))
    real = await pin_real_note(client, fridge.slug)

    with pytest.raises(SeedError, match="overflow"):
        await seed(sessions_of(engine), fridge.slug)

    _, notes = await listed(client, fridge.slug)
    assert [note["id"] for note in notes] == [real["id"]]


async def test_fills_the_fridge_exactly_when_it_has_room(
    engine: AsyncEngine, client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge(capacity=len(EXAMPLES) + 1)
    real = await pin_real_note(client, fridge.slug)

    await seed(sessions_of(engine), fridge.slug)

    _, notes = await listed(client, fridge.slug)
    assert len(notes) == len(EXAMPLES) + 1
    assert real["id"] in {note["id"] for note in notes}


async def test_unknown_fridge_is_reported(engine: AsyncEngine) -> None:
    with pytest.raises(SeedError, match="not found"):
        await seed(sessions_of(engine), "no-such-fridge")


def test_examples_use_the_paper_shapes_the_user_wants_to_see() -> None:
    shapes = [example.shape for example in EXAMPLES]
    assert shapes.count(PaperShape.SQUARE) >= 4
    assert {
        PaperShape.HEART,
        PaperShape.FLOWER,
        PaperShape.STAR,
        PaperShape.CLOUD,
        PaperShape.CIRCLE,
    } <= set(shapes)


@pytest.mark.parametrize(
    ("url", "yes_dev_db"),
    [
        ("postgresql+asyncpg://user:pw@db:5432/fridge", False),
        ("postgresql+asyncpg://user:pw@prod.example.com:5432/fridge", True),
    ],
)
def test_runs_on_the_compose_database_or_when_told_it_is_a_dev_one(
    url: str, yes_dev_db: bool
) -> None:
    seeding.refuse_unless_dev(url, yes_dev_db)


async def test_refuses_any_other_database_without_the_flag(
    capsys: pytest.CaptureFixture[str],
) -> None:
    url = "postgresql+asyncpg://user:s3cret@prod.example.com:5432/fridge"

    code = await seeding.run([], url)

    captured = capsys.readouterr()
    assert code == 1
    assert "--yes-dev-db" in captured.err
    assert "prod.example.com" in captured.err
    assert "s3cret" not in captured.err + captured.out
    assert captured.out == ""
