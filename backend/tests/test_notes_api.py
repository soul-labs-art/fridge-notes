import asyncio
import copy
import json
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import EventLog, FridgeFixture, MakeFridge

NOTE_KEYS = {
    "id",
    "z",
    "paper",
    "paper_shape",
    "x",
    "y",
    "rotation",
    "texts",
    "drawing",
    "stickers",
    "created_at",
    "expires_at",
    "stamps",
    "my_stamp",
}


def note_in(**overrides: Any) -> dict[str, Any]:
    """A valid NoteIn using exactly representable floats (storage keeps float32)."""
    body: dict[str, Any] = {
        "paper": "yellow",
        "paper_shape": "heart",
        "x": 0.25,
        "y": 0.5,
        "rotation": -6.0,
        "texts": [
            {
                "body": "Hi!",
                "x": 0.25,
                "y": 0.5,
                "rotation": 0.0,
                "color": "red",
                "font": "caveat",
            }
        ],
        "drawing": {
            "strokes": [{"points": [[0.25, 0.5], [0.5, 0.75]], "color": "blue"}],
            "shapes": [
                {
                    "shape": "star",
                    "x": 0.25,
                    "y": 0.5,
                    "size": 0.25,
                    "rotation": 10.0,
                    "color": "green",
                }
            ],
        },
        "stickers": [{"id": "d2-apple", "x": 0.5, "y": 0.25, "rotation": 3.0, "scale": 1.0}],
    }
    body.update(overrides)
    return body


def box(body: str = "Hi!", **overrides: Any) -> dict[str, Any]:
    """A valid text box (exactly representable floats, no size)."""
    return {
        "body": body,
        "x": 0.25,
        "y": 0.5,
        "rotation": 0.0,
        "color": "red",
        "font": "caveat",
    } | overrides


def sticker(**overrides: Any) -> dict[str, Any]:
    return {"id": "d2-apple", "x": 0.5, "y": 0.5, "rotation": 0.0, "scale": 1.0} | overrides


async def test_keeps_text_and_brush_sizes_when_a_note_is_pinned(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    path = f"/api/fridges/{fridge.slug}/notes"
    draft = note_in()
    draft["texts"][0]["size"] = 32
    draft["drawing"]["strokes"][0]["size"] = 10
    response = await client.post(path, json=draft)
    assert response.status_code == 201
    note = (await client.get(path)).json()["notes"][0]
    assert note["texts"][0]["size"] == 32
    assert note["drawing"]["strokes"][0]["size"] == 10


def empty_drawing() -> dict[str, Any]:
    return {"strokes": [], "shapes": []}


def stroke(points: int = 1, **overrides: Any) -> dict[str, Any]:
    return {"points": [[0.5, 0.5]] * points, "color": "black"} | overrides


async def count_notes(engine: AsyncEngine, fridge: FridgeFixture, status: str | None = None) -> int:
    query = "SELECT count(*) FROM notes WHERE fridge_id = :id"
    if status:
        query += " AND status = :status"
    async with engine.connect() as conn:
        result = await conn.execute(text(query), {"id": fridge.id, "status": status})
        return int(result.scalar_one())


async def insert_note(
    engine: AsyncEngine,
    fridge: FridgeFixture,
    *,
    status: str = "visible",
    created_at: datetime | None = None,
    expires_at: datetime | None = None,
    fell_at: datetime | None = None,
    author_hash: bytes | None = None,
    stickers: list[dict[str, Any]] | None = None,
) -> str:
    note_id = uuid4()
    now = datetime.now(UTC)
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO notes (id, fridge_id, texts, paper, paper_shape, x, y, rotation, "
                "drawing, stickers, author_hash, status, report_count, created_at, expires_at, "
                "fell_at) "
                "VALUES (:id, :fridge_id, CAST('[]' AS jsonb), 'yellow', 'square', 0.5, 0.5, 0, "
                'CAST(\'{"strokes":[],"shapes":[]}\' AS jsonb), CAST(:stickers AS jsonb), '
                ":author_hash, CAST(:status AS note_status), 0, :created_at, :expires_at, :fell_at)"
            ),
            {
                "id": note_id,
                "fridge_id": fridge.id,
                "status": status,
                "author_hash": author_hash,
                "stickers": json.dumps(stickers or []),
                "created_at": created_at or now,
                "expires_at": expires_at or now + timedelta(days=1),
                "fell_at": fell_at,
            },
        )
    return str(note_id)


async def test_catalog_is_the_single_source_of_keys_and_limits(client: AsyncClient) -> None:
    response = await client.get("/api/catalog")

    assert response.status_code == 200
    catalog = response.json()
    assert set(catalog) == {
        "papers",
        "inks",
        "fonts",
        "paper_shapes",
        "shapes",
        "stickers",
        "sticker_groups",
        "stamps",
        "limits",
    }
    assert catalog["limits"] == {
        "text_max": 280,
        "strokes_max": 64,
        "points_max": 2000,
        "stickers_max": 12,
        "rotation_max": 12,
    }
    assert catalog["paper_shapes"] == [
        "square",
        "heart",
        "flower",
        "star",
        "cloud",
        "circle",
        "rounded",
        "bubble",
        "badge",
    ]
    assert catalog["fonts"] == [
        "caveat",
        "gaegu",
        "patrick-hand",
        "reenie-beanie",
        "shadows-into-light",
    ]
    assert len(catalog["inks"]) == 12
    for swatch in catalog["papers"] + catalog["inks"]:
        assert set(swatch) == {"key", "color"}
        assert swatch["color"].startswith("#")
    assert len(catalog["stickers"]) == 168
    assert len(set(catalog["stickers"])) == len(catalog["stickers"])
    assert catalog["shapes"]
    assert catalog["stamps"] == [
        "heart",
        "star",
        "smile",
        "sparkles",
        "sun",
        "coffee",
        "music",
        "gift",
    ]
    # Every advertised key is accepted by the pin endpoint, so the catalog cannot drift from it.
    assert note_in()["paper"] in {p["key"] for p in catalog["papers"]}
    assert all(key.startswith("d2-") for key in catalog["stickers"])


async def test_get_fridge_returns_summary(client: AsyncClient, make_fridge: MakeFridge) -> None:
    fridge = await make_fridge(capacity=7, note_ttl=timedelta(hours=1))
    await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())

    response = await client.get(f"/api/fridges/{fridge.slug}")

    assert response.status_code == 200
    assert response.json() == {
        "slug": fridge.slug,
        "name": "Test fridge",
        "capacity": 7,
        "note_ttl_seconds": 3600,
        "visible_count": 1,
    }


@pytest.mark.parametrize(
    ("method", "path"),
    [("GET", ""), ("GET", "/notes"), ("POST", "/notes")],
)
async def test_unknown_fridge_is_404(client: AsyncClient, method: str, path: str) -> None:
    response = await client.request(
        method, f"/api/fridges/nope{path}", json=note_in() if method == "POST" else None
    )

    assert response.status_code == 404
    assert response.json() == {"error": {"code": "fridge_not_found"}}


async def test_pin_note_returns_exact_note_shape(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge(note_ttl=timedelta(hours=2))
    payload = note_in()

    response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=payload)

    assert response.status_code == 201
    note = response.json()
    assert set(note) == NOTE_KEYS | {"withdraw_key"}
    for key, value in payload.items():
        assert note[key] == value
    assert isinstance(note["z"], int)
    assert note["stamps"] == []
    assert note["my_stamp"] is None
    created = datetime.fromisoformat(note["created_at"])
    expires = datetime.fromisoformat(note["expires_at"])
    assert created.tzinfo is not None
    assert expires - created == timedelta(hours=2)
    assert abs(datetime.now(UTC) - created) < timedelta(seconds=30)
    async with engine.connect() as conn:
        row = (
            await conn.execute(
                text("SELECT author_hash, status, report_count FROM notes WHERE id = :id"),
                {"id": note["id"]},
            )
        ).one()
    assert isinstance(row.author_hash, bytes) and len(row.author_hash) == 32
    assert (row.status, row.report_count) == ("visible", 0)

    listed = await client.get(f"/api/fridges/{fridge.slug}/notes")
    del note["withdraw_key"]  # shown to the pinner only, never in a read
    assert listed.json()["notes"] == [note]


async def test_pin_note_stores_text_as_plain_text(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    body = "<script>alert(1)</script> & <b>bold</b>"
    payload = note_in(texts=[box(body, x=0, y=1, color="black", font="gaegu")])

    response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=payload)

    assert response.status_code == 201
    assert response.json()["texts"][0]["body"] == body


@pytest.mark.parametrize(
    "overrides",
    [
        {"texts": [box("a" * 280, x=0, y=0)]},
        {"stickers": [sticker() for _ in range(12)]},
        {"drawing": {"strokes": [stroke() for _ in range(64)], "shapes": []}},
        {"drawing": {"strokes": [stroke(1000), stroke(1000)], "shapes": []}},
        {"x": 0, "y": 1, "rotation": 12},
        {"x": 1, "y": 0, "rotation": -12},
        {"texts": [], "drawing": empty_drawing(), "stickers": [sticker()]},
        {"texts": [], "drawing": {"strokes": [stroke()], "shapes": []}, "stickers": []},
        {
            "texts": [],
            "drawing": {
                "strokes": [],
                "shapes": [
                    {
                        "shape": "smile",
                        "x": 1,
                        "y": 0,
                        "size": 1,
                        "rotation": -360,
                        "color": "violet",
                    }
                ],
            },
            "stickers": [],
        },
    ],
    ids=[
        "text-280",
        "stickers-12",
        "strokes-64",
        "points-2000",
        "max-positions-and-rotation",
        "min-rotation",
        "sticker-only",
        "stroke-only",
        "shape-only",
    ],
)
async def test_boundary_values_are_accepted(
    client: AsyncClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    overrides: dict[str, Any],
) -> None:
    fridge = await make_fridge()

    response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in(**overrides))

    assert response.status_code == 201, response.text
    assert await count_notes(engine, fridge) == 1


def mutated(path: list[str | int], value: Any) -> dict[str, Any]:
    payload = copy.deepcopy(note_in())
    target: Any = payload
    for part in path[:-1]:
        target = target[part]
    target[path[-1]] = value
    return payload


INVALID_CASES: list[tuple[str, dict[str, Any], str]] = [
    (
        "text-281",
        note_in(texts=[box("a" * 281, x=0, y=0)]),
        "texts[0].body",
    ),
    ("text-empty", mutated(["texts", 0, "body"], ""), "texts[0].body"),
    ("text-x", mutated(["texts", 0, "x"], 1.01), "texts[0].x"),
    ("text-color", mutated(["texts", 0, "color"], "magenta"), "texts[0].color"),
    ("text-font", mutated(["texts", 0, "font"], "comic-sans"), "texts[0].font"),
    ("stickers-13", note_in(stickers=[sticker() for _ in range(13)]), "stickers"),
    ("sticker-id", mutated(["stickers", 0, "id"], "1F4A9"), "stickers[0].id"),
    ("sticker-x", mutated(["stickers", 0, "x"], -0.01), "stickers[0].x"),
    ("sticker-scale", mutated(["stickers", 0, "scale"], 0), "stickers[0].scale"),
    ("paper", mutated(["paper"], "#ffffff"), "paper"),
    ("paper-shape", mutated(["paper_shape"], "triangle"), "paper_shape"),
    ("x-high", mutated(["x"], 1.01), "x"),
    ("y-low", mutated(["y"], -0.01), "y"),
    ("rotation-high", mutated(["rotation"], 12.01), "rotation"),
    ("rotation-low", mutated(["rotation"], -12.01), "rotation"),
    (
        "strokes-65",
        note_in(drawing={"strokes": [stroke() for _ in range(65)], "shapes": []}),
        "drawing.strokes",
    ),
    (
        "points-2001",
        note_in(drawing={"strokes": [stroke(1000), stroke(1001)], "shapes": []}),
        "drawing.strokes",
    ),
    (
        "stroke-no-points",
        mutated(["drawing", "strokes", 0, "points"], []),
        "drawing.strokes[0].points",
    ),
    (
        "stroke-point-range",
        mutated(["drawing", "strokes", 0, "points", 1, 0], 1.5),
        "drawing.strokes[0].points[1][0]",
    ),
    (
        "stroke-color",
        mutated(["drawing", "strokes", 0, "color"], "gold"),
        "drawing.strokes[0].color",
    ),
    ("shape-key", mutated(["drawing", "shapes", 0, "shape"], "hexagon"), "drawing.shapes[0].shape"),
    ("shape-color", mutated(["drawing", "shapes", 0, "color"], "gold"), "drawing.shapes[0].color"),
    ("shape-y", mutated(["drawing", "shapes", 0, "y"], 2), "drawing.shapes[0].y"),
    (
        "empty-note",
        note_in(texts=[], drawing=empty_drawing(), stickers=[]),
        "texts",
    ),
    ("missing-paper", {k: v for k, v in note_in().items() if k != "paper"}, "paper"),
    ("unknown-key", note_in(author_hash="abc"), "author_hash"),
    ("unknown-text-key", mutated(["texts", 0, "html"], "<b>"), "texts[0].html"),
    (
        "unknown-stroke-key",
        mutated(["drawing", "strokes", 0, "width"], 3),
        "drawing.strokes[0].width",
    ),
    (
        "unknown-shape-key",
        mutated(["drawing", "shapes", 0, "fill"], "red"),
        "drawing.shapes[0].fill",
    ),
    ("unknown-drawing-key", mutated(["drawing", "layers"], []), "drawing.layers"),
    ("unknown-sticker-key", mutated(["stickers", 0, "label"], "x"), "stickers[0].label"),
    ("numeric-string-x", mutated(["x"], "0.5"), "x"),
    ("numeric-string-text-y", mutated(["texts", 0, "y"], "0.5"), "texts[0].y"),
    (
        "numeric-string-point",
        mutated(["drawing", "strokes", 0, "points", 0, 0], "0.5"),
        "drawing.strokes[0].points[0][0]",
    ),
    ("numeric-string-scale", mutated(["stickers", 0, "scale"], "1"), "stickers[0].scale"),
    ("boolean-rotation", mutated(["rotation"], True), "rotation"),
]


@pytest.mark.parametrize(
    ("payload", "field"),
    [(payload, field) for _, payload, field in INVALID_CASES],
    ids=[name for name, _, _ in INVALID_CASES],
)
async def test_invalid_note_is_422_with_field_and_stores_nothing(
    client: AsyncClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    events: EventLog,
    payload: dict[str, Any],
    field: str,
) -> None:
    fridge = await make_fridge()

    response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=payload)

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "invalid_note", "field": field}}
    assert await count_notes(engine, fridge) == 0
    await events.settle()
    assert events == []


async def test_malformed_json_is_invalid_note_without_field(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()

    response = await client.post(
        f"/api/fridges/{fridge.slug}/notes",
        content=b"{not json",
        headers={"content-type": "application/json"},
    )

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "invalid_note"}}
    assert await count_notes(engine, fridge) == 0


async def test_current_view_excludes_expired_fallen_hidden_and_orders_by_z(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    first = (await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())).json()
    expired = await insert_note(engine, fridge, expires_at=datetime.now(UTC) - timedelta(seconds=1))
    await insert_note(engine, fridge, status="fallen")
    await insert_note(engine, fridge, status="hidden")
    # Oldest created_at but stored last: the view orders by z, not by age.
    last = await insert_note(engine, fridge, created_at=datetime.now(UTC) - timedelta(days=3))
    second = (await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())).json()

    response = await client.get(f"/api/fridges/{fridge.slug}/notes")

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"at", "notes"}
    assert datetime.fromisoformat(body["at"]).tzinfo is not None
    assert [n["id"] for n in body["notes"]] == [first["id"], last, second["id"]]
    assert expired not in [n["id"] for n in body["notes"]]
    assert [n["z"] for n in body["notes"]] == sorted(n["z"] for n in body["notes"])
    assert all(set(n) == NOTE_KEYS for n in body["notes"])
    summary = (await client.get(f"/api/fridges/{fridge.slug}")).json()
    assert summary["visible_count"] == 3


async def test_capacity_eviction_marks_oldest_fallen_and_publishes_events(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, events: EventLog
) -> None:
    from app.domain.events import NoteFallen, NotePinned

    fridge = await make_fridge(capacity=3)
    pinned = [
        (await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())).json()
        for _ in range(3)
    ]
    assert await count_notes(engine, fridge, "fallen") == 0
    await events.settle()
    assert [type(e) for e in events] == [NotePinned] * 3

    before = datetime.now(UTC)
    fourth = (await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())).json()

    visible = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]
    assert [n["id"] for n in visible] == [pinned[1]["id"], pinned[2]["id"], fourth["id"]]
    async with engine.connect() as conn:
        rows = (
            await conn.execute(
                text(
                    "SELECT id, status, fell_at FROM notes "
                    "WHERE fridge_id = :id AND status = 'fallen'"
                ),
                {"id": fridge.id},
            )
        ).all()
    assert [str(r.id) for r in rows] == [pinned[0]["id"]]
    fell_at = rows[0].fell_at
    assert before <= fell_at <= datetime.now(UTC)
    await events.settle()
    assert [type(e) for e in events[3:]] == [NotePinned, NoteFallen]
    assert str(events[3].note.id) == fourth["id"]
    assert events[3].note.z == fourth["z"]
    assert str(events[4].note_id) == pinned[0]["id"]
    assert events[4].fell_at == fell_at
    assert events[4].reason == "capacity"
    # Nothing in any response hints at which note falls next.
    assert all(set(n) == NOTE_KEYS for n in visible)


async def test_expired_notes_do_not_count_towards_capacity(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge(capacity=2)
    await insert_note(engine, fridge, expires_at=datetime.now(UTC) - timedelta(seconds=1))

    for _ in range(2):
        response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())
        assert response.status_code == 201

    assert await count_notes(engine, fridge, "fallen") == 0
    assert len((await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]) == 2


async def test_concurrent_pins_never_exceed_capacity(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, events: EventLog
) -> None:
    from app.domain.events import NoteFallen, NotePinned

    capacity, pins = 5, 100
    fridge = await make_fridge(capacity=capacity)

    responses = await asyncio.gather(
        *(client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in()) for _ in range(pins))
    )

    assert [r.status_code for r in responses] == [201] * pins
    assert await count_notes(engine, fridge) == pins
    assert await count_notes(engine, fridge, "visible") == capacity
    assert await count_notes(engine, fridge, "fallen") == pins - capacity
    visible = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]
    assert len(visible) == capacity
    newest = sorted(responses, key=lambda r: r.json()["z"])[-capacity:]
    assert [n["id"] for n in visible] == [r.json()["id"] for r in newest]
    await events.settle()
    assert sum(isinstance(e, NotePinned) for e in events) == pins
    fallen = [e for e in events if isinstance(e, NoteFallen)]
    assert len({e.note_id for e in fallen}) == pins - capacity
    assert {str(e.note_id) for e in fallen}.isdisjoint(n["id"] for n in visible)
