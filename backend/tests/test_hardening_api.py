import json
from collections.abc import AsyncIterator
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import EventLog, MakeFridge
from tests.test_notes_api import count_notes, note_in

LIMIT = 64 * 1024
PAYLOAD_TOO_LARGE = {"error": {"code": "payload_too_large"}}


def text_in(body: str) -> dict[str, Any]:
    return {"body": body, "x": 0.25, "y": 0.5, "rotation": 0.0, "color": "red", "font": "caveat"}


@pytest.mark.parametrize(
    "body",
    [
        "a\x00b",
        "\x00",
        "hola\x00",
        "   ",
        "\n\t \r",
        "\u00a0\u3000\u2003",
        "\u200b",
        "\u200c\u200d",
        "\u2060",
        "\ufeff",
        " \u200b \n\ufeff\u2060\t\u200c ",
    ],
    ids=[
        "nul-inside",
        "nul-alone",
        "nul-at-end",
        "spaces",
        "controls",
        "unicode-spaces",
        "zero-width-space",
        "zero-width-joiners",
        "word-joiner",
        "byte-order-mark",
        "invisible-mixed-with-whitespace",
    ],
)
async def test_nul_or_blank_text_is_invalid_note_and_stores_nothing(
    client: AsyncClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    events: EventLog,
    body: str,
) -> None:
    fridge = await make_fridge()

    response = await client.post(
        f"/api/fridges/{fridge.slug}/notes", json=note_in(texts=[text_in(body)])
    )

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "invalid_note", "field": "texts[0].body"}}
    assert await count_notes(engine, fridge) == 0
    assert (await client.get(f"/api/fridges/{fridge.slug}")).json()["visible_count"] == 0
    await events.settle()
    assert events == []


async def test_text_with_inner_or_surrounding_whitespace_is_still_accepted(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()

    response = await client.post(
        f"/api/fridges/{fridge.slug}/notes", json=note_in(texts=[text_in("  hola \n mundo ")])
    )

    assert response.status_code == 201
    assert response.json()["texts"][0]["body"] == "  hola \n mundo "


@pytest.mark.parametrize(
    "body",
    ["hola\u200b", "\u200bhola", "\U0001f468\u200d\U0001f469\u200d\U0001f467", "\ufeff.\u2060"],
)
async def test_text_that_shows_something_is_accepted_even_with_invisible_characters(
    client: AsyncClient, make_fridge: MakeFridge, body: str
) -> None:
    fridge = await make_fridge()

    response = await client.post(
        f"/api/fridges/{fridge.slug}/notes", json=note_in(texts=[text_in(body)])
    )

    assert response.status_code == 201
    assert response.json()["texts"][0]["body"] == body


BAD_SLUGS = {
    "nul": "%00",
    "nul inside": "a%00b",
    "uppercase": "Global",
    "space": "a%20b",
    "non ascii": "%C3%B1",
    "newline": "global%0A",
    "underscore": "a_b",
    "65 characters": "a" * 65,
}


@pytest.mark.parametrize("slug", list(BAD_SLUGS.values()), ids=list(BAD_SLUGS))
async def test_a_slug_that_cannot_name_a_fridge_is_404_on_every_fridge_route(
    client: AsyncClient, engine: AsyncEngine, slug: str
) -> None:
    async with engine.connect() as conn:
        notes_before = (await conn.execute(text("SELECT count(*) FROM notes"))).scalar_one()
    base = f"/api/fridges/{slug}"
    note_id = "9d2b7c1e-5a0f-4c3e-8d6a-1f2e3d4c5b6a"

    responses = [
        await client.get(base),
        await client.get(f"{base}/notes"),
        await client.get(f"{base}/notes", params={"at": "2026-01-01T00:00:00Z"}),
        await client.get(f"{base}/calendar", params={"month": "2026-01"}),
        await client.post(f"{base}/notes", json=note_in()),
        await client.post(f"{base}/notes/{note_id}/reports"),
    ]

    assert [r.status_code for r in responses] == [404] * 6
    assert {r.text for r in responses} == {'{"error":{"code":"fridge_not_found"}}'}
    async with engine.connect() as conn:
        assert (await conn.execute(text("SELECT count(*) FROM notes"))).scalar_one() == notes_before


async def test_a_slug_of_64_valid_characters_is_looked_up_and_the_seeded_fridge_still_works(
    client: AsyncClient,
) -> None:
    unknown = await client.get("/api/fridges/" + "a-1" * 21 + "z")
    seeded = await client.get("/api/fridges/global")

    assert unknown.status_code == 404
    assert unknown.json() == {"error": {"code": "fridge_not_found"}}
    assert seeded.status_code == 200
    assert seeded.json()["slug"] == "global"


async def test_a_body_over_64_kib_is_413_before_it_is_parsed(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, events: EventLog
) -> None:
    fridge = await make_fridge()

    # Not even JSON: a parser would answer 422, so a 413 proves it was refused unread.
    response = await client.post(f"/api/fridges/{fridge.slug}/notes", content=b"x" * (LIMIT + 1))

    assert response.status_code == 413
    assert response.json() == PAYLOAD_TOO_LARGE
    assert await count_notes(engine, fridge) == 0
    assert (await client.get(f"/api/fridges/{fridge.slug}")).json()["visible_count"] == 0
    await events.settle()
    assert events == []


async def test_a_body_of_exactly_64_kib_is_still_parsed(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    body = json.dumps(note_in()).encode()
    body += b" " * (LIMIT - len(body))

    response = await client.post(
        f"/api/fridges/{fridge.slug}/notes",
        content=body,
        headers={"content-type": "application/json"},
    )

    assert len(body) == LIMIT
    assert response.status_code == 201


async def test_a_body_one_byte_over_the_limit_is_413_even_when_it_is_valid_json(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    body = json.dumps(note_in()).encode()
    body += b" " * (LIMIT + 1 - len(body))

    response = await client.post(
        f"/api/fridges/{fridge.slug}/notes",
        content=body,
        headers={"content-type": "application/json"},
    )

    assert response.status_code == 413
    assert response.json() == PAYLOAD_TOO_LARGE
    assert await count_notes(engine, fridge) == 0


async def test_a_streamed_body_without_content_length_is_capped_too(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()

    async def chunks() -> AsyncIterator[bytes]:
        for _ in range(80):  # 80 KiB in 1 KiB chunks, announced by no Content-Length
            yield b" " * 1024

    response = await client.post(f"/api/fridges/{fridge.slug}/notes", content=chunks())

    assert response.status_code == 413
    assert response.json() == PAYLOAD_TOO_LARGE
    assert await count_notes(engine, fridge) == 0


async def test_the_cap_applies_to_pinning_only(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()

    # Reports and reads keep their previous behaviour: nothing to cap, nothing to break.
    report = await client.post(f"/api/fridges/{fridge.slug}/notes/not-a-uuid/reports")
    listing = await client.get(f"/api/fridges/{fridge.slug}/notes")

    assert report.status_code == 404
    assert listing.status_code == 200
