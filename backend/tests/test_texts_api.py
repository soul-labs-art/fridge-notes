"""T17 (S23): several rotatable text boxes per note: `texts` replaces the single `text`."""

from datetime import UTC, datetime
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import EventLog, FridgeFixture, MakeFridge, NewFridge, Workers
from tests.test_notes_api import NOTE_KEYS, box, count_notes, note_in, sticker
from tests.ws_support import connect, pin_ok


def invalid(field: str) -> dict[str, Any]:
    return {"error": {"code": "invalid_note", "field": field}}


async def pin(client: AsyncClient, fridge: FridgeFixture, **overrides: Any) -> Any:
    return await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in(**overrides))


async def test_several_rotated_boxes_round_trip_through_every_view(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    boxes = [
        box("Primero", x=0.125, y=0.25, rotation=33.5, size=32, width=0.35),
        box("Más lejos", x=0.75, y=0.875, rotation=-180.0, color="blue", font="gaegu"),
        box("Torcido", x=0.5, y=0.5, rotation=180.0, color="violet", font="reenie-beanie", size=16),
        box("Recto", x=0.0, y=1.0, rotation=0.0, size=48),
    ]

    response = await pin(client, fridge, texts=boxes)

    assert response.status_code == 201, response.text
    note = response.json()
    assert set(note) == NOTE_KEYS | {"withdraw_key"} and "text" not in note
    del note["withdraw_key"]
    assert note["texts"] == boxes
    listed = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]
    assert listed == [note]
    at = datetime.now(UTC).isoformat()
    as_of = await client.get(f"/api/fridges/{fridge.slug}/notes", params={"at": at})
    assert as_of.json()["notes"] == [note]
    async with engine.connect() as conn:
        stored = (
            await conn.execute(text("SELECT texts FROM notes WHERE id = :id"), {"id": note["id"]})
        ).scalar_one()
    assert stored == boxes


@pytest.mark.parametrize(
    "texts",
    [
        [box(f"nota {n}") for n in range(6)],
        [box("a" * 70) for _ in range(4)],
        [box("a" * 200), box("b" * 80)],
        [box("a" * 280)],
        [box("x", rotation=180), box("y", rotation=-180), box("z", rotation=179.5)],
        [box("x", size=16), box("y", size=48)],
    ],
    ids=["six-boxes", "total-280-in-four", "total-280-in-two", "one-box-280", "rotation", "sizes"],
)
async def test_limits_are_inclusive(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, texts: list[dict[str, Any]]
) -> None:
    fridge = await make_fridge()

    response = await pin(client, fridge, texts=texts)

    assert response.status_code == 201, response.text
    assert response.json()["texts"] == texts
    assert await count_notes(engine, fridge) == 1


async def test_a_note_may_have_no_text_when_it_carries_something_else(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()

    response = await pin(
        client, fridge, texts=[], drawing={"strokes": [], "shapes": []}, stickers=[sticker()]
    )

    assert response.status_code == 201
    assert response.json()["texts"] == []


INVALID: dict[str, tuple[dict[str, Any], str]] = {
    "seven boxes": (note_in(texts=[box(f"n{n}") for n in range(7)]), "texts"),
    "total 281 in two": (note_in(texts=[box("a" * 200), box("b" * 81)]), "texts"),
    "total 281 in seven short ones is first the count": (
        note_in(texts=[box("a" * 41) for _ in range(7)]),
        "texts",
    ),
    "one body 281": (note_in(texts=[box("a" * 281)]), "texts[0].body"),
    "rotation 181": (note_in(texts=[box("a", rotation=181)]), "texts[0].rotation"),
    "rotation -181": (note_in(texts=[box("a"), box("b", rotation=-181)]), "texts[1].rotation"),
    "rotation nan": (note_in(texts=[box("a", rotation="NaN")]), "texts[0].rotation"),
    "rotation missing": (
        note_in(texts=[{k: v for k, v in box("a").items() if k != "rotation"}]),
        "texts[0].rotation",
    ),
    "rotation string": (note_in(texts=[box("a", rotation="10")]), "texts[0].rotation"),
    "size 15": (note_in(texts=[box("a", size=15)]), "texts[0].size"),
    "size 49": (note_in(texts=[box("a"), box("b", size=49)]), "texts[1].size"),
    "width too narrow": (note_in(texts=[box("a", width=0.19)]), "texts[0].width"),
    "width as string": (note_in(texts=[box("a", width="0.5")]), "texts[0].width"),
    "empty body": (note_in(texts=[box("a"), box("")]), "texts[1].body"),
    "blank body": (note_in(texts=[box("a"), box("  \n ")]), "texts[1].body"),
    "invisible body": (note_in(texts=[box("a"), box("\u200b\u2060\ufeff")]), "texts[1].body"),
    "nul body": (note_in(texts=[box("a"), box("b\x00")]), "texts[1].body"),
    "x out of range": (note_in(texts=[box("a", x=1.01)]), "texts[0].x"),
    "y out of range": (note_in(texts=[box("a"), box("b", y=-0.01)]), "texts[1].y"),
    "color": (note_in(texts=[box("a", color="magenta")]), "texts[0].color"),
    "font": (note_in(texts=[box("a"), box("b", font="comic-sans")]), "texts[1].font"),
    "unknown key in a box": (note_in(texts=[box("a"), box("b", html="<b>")]), "texts[1].html"),
    "texts not a list": (note_in(texts=box("a")), "texts"),
    "texts null": (note_in(texts=None), "texts"),
    "a box that is no object": (note_in(texts=["hola"]), "texts[0]"),
    "nothing at all": (
        note_in(texts=[], drawing={"strokes": [], "shapes": []}, stickers=[]),
        "texts",
    ),
    "the old text key": (note_in(text=box("a")), "text"),
}


@pytest.mark.parametrize(("payload", "expected"), list(INVALID.values()), ids=list(INVALID))
async def test_an_invalid_texts_payload_is_422_on_the_exact_field_and_stores_nothing(
    client: AsyncClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    events: EventLog,
    payload: dict[str, Any],
    expected: str,
) -> None:
    fridge = await make_fridge()

    response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=payload)

    assert response.status_code == 422
    assert response.json() == invalid(expected)
    assert await count_notes(engine, fridge) == 0
    await events.settle()
    assert events == []


async def test_a_body_without_texts_but_with_the_old_text_key_is_422(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    payload = note_in()
    del payload["texts"]
    payload["text"] = box("hola")

    response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=payload)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_note"
    assert await count_notes(engine, fridge) == 0


async def test_the_filter_checks_every_box_and_a_rejection_stores_nothing(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, events: EventLog
) -> None:
    fridge = await make_fridge()
    headers = {"X-Forwarded-For": "203.0.113.50"}
    texts = [box("Hola"), box("eres una PUTA"), box("adiós")]

    rejected = await client.post(
        f"/api/fridges/{fridge.slug}/notes", json=note_in(texts=texts), headers=headers
    )

    assert rejected.status_code == 422
    assert rejected.json() == {"error": {"code": "text_rejected"}}
    assert await count_notes(engine, fridge) == 0
    await events.settle()
    assert events == []
    # Nothing was stored, so the visitor's rate limit is untouched.
    clean = await client.post(
        f"/api/fridges/{fridge.slug}/notes",
        json=note_in(texts=[box("Hola"), box("adiós")]),
        headers=headers,
    )
    assert clean.status_code == 201


def test_note_pinned_over_the_websocket_carries_texts(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    boxes = [box("Uno", rotation=45.5, size=24), box("Dos", x=0.75, rotation=-90.0)]
    with connect(a, fridge.slug) as socket:
        socket.joined()

        note = pin_ok(b, fridge.slug, texts=boxes)

        message = socket.recv_note_event()
    assert message == {"type": "note.pinned", "note": note}
    assert message["note"]["texts"] == boxes
    assert "text" not in message["note"]
