"""Durable probes from the independent T3 verification of the pin/list endpoints.

Every concurrent request comes from its own visitor: the `client` fixture gives each request a
fresh X-Forwarded-For, so the per-visitor note rate limit (1 per 30 s) never interferes.
"""

import asyncio
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import MakeFridge
from tests.test_notes_api import count_notes, insert_note, note_in


async def test_readers_racing_concurrent_pins_never_see_more_than_capacity(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    capacity, pins = 5, 120
    fridge = await make_fridge(capacity=capacity)
    pinning = True
    seen: list[tuple[int, int]] = []

    async def read() -> None:
        while pinning:
            listed = await client.get(f"/api/fridges/{fridge.slug}/notes")
            summary = await client.get(f"/api/fridges/{fridge.slug}")
            seen.append((len(listed.json()["notes"]), summary.json()["visible_count"]))

    readers = [asyncio.create_task(read()) for _ in range(4)]
    responses = await asyncio.gather(
        *(client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in()) for _ in range(pins))
    )
    pinning = False
    await asyncio.gather(*readers)

    assert [r.status_code for r in responses] == [201] * pins
    assert seen
    assert max(listed for listed, _ in seen) <= capacity
    assert max(count for _, count in seen) <= capacity
    async with engine.connect() as conn:
        rows = (
            await conn.execute(
                text("SELECT status, fell_at FROM notes WHERE fridge_id = :id"), {"id": fridge.id}
            )
        ).all()
    assert len(rows) == pins
    # status fallen <=> fell_at set
    assert all((row.status == "fallen") == (row.fell_at is not None) for row in rows)
    assert sum(row.status == "fallen" for row in rows) == pins - capacity


async def test_two_fridges_pinned_concurrently_each_keep_their_capacity(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    capacity, pins = 5, 60
    first, second = await make_fridge(capacity=capacity), await make_fridge(capacity=capacity)

    responses = await asyncio.gather(
        *(
            client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())
            for _ in range(pins)
            for fridge in (first, second)
        )
    )

    assert {r.status_code for r in responses} == {201}
    for fridge in (first, second):
        assert await count_notes(engine, fridge) == pins
        assert await count_notes(engine, fridge, "visible") == capacity
        assert await count_notes(engine, fridge, "fallen") == pins - capacity
        assert len((await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]) == 5


async def test_a_hidden_note_is_excluded_from_the_list_and_the_visible_count(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    visible = await insert_note(engine, fridge)
    await insert_note(engine, fridge, status="hidden")

    listed = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]
    summary = (await client.get(f"/api/fridges/{fridge.slug}")).json()

    assert [n["id"] for n in listed] == [visible]
    assert summary["visible_count"] == 1


@pytest.mark.parametrize("method", ["PUT", "PATCH", "DELETE"])
async def test_the_notes_collection_cannot_be_edited_or_deleted(
    client: AsyncClient, make_fridge: MakeFridge, method: str
) -> None:
    fridge = await make_fridge()
    pinned = (await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())).json()
    pinned.pop("withdraw_key")

    response = await client.request(
        method, f"/api/fridges/{fridge.slug}/notes", json=note_in(paper="blue")
    )

    assert response.status_code in {404, 405}
    listed = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]
    assert listed == [pinned]


@pytest.mark.parametrize("method", ["PUT", "PATCH"])
async def test_a_note_cannot_be_edited(
    client: AsyncClient, make_fridge: MakeFridge, method: str
) -> None:
    fridge = await make_fridge()
    pinned = (await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())).json()
    pinned.pop("withdraw_key")

    response = await client.request(
        method, f"/api/fridges/{fridge.slug}/notes/{pinned['id']}", json=note_in(paper="blue")
    )

    assert response.status_code in {404, 405}
    listed = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]
    assert listed == [pinned]


async def test_a_note_is_deleted_only_with_its_withdrawal_key(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    pinned = (await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())).json()
    key = pinned.pop("withdraw_key")
    path = f"/api/fridges/{fridge.slug}/notes/{pinned['id']}"

    without = await client.delete(path)

    assert (without.status_code, without.json()) == (403, {"error": {"code": "not_your_note"}})
    assert (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"] == [pinned]
    assert (await client.delete(path, headers={"X-Withdraw-Key": key})).status_code == 204
    assert (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"] == []


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        ({"author_hash": "00"}, "author_hash"),
        ({"status": "hidden"}, "status"),
        ({"report_count": 99}, "report_count"),
        ({"id": "6f1d1b0e-0000-4000-8000-000000000000"}, "id"),
    ],
)
async def test_unknown_keys_are_rejected_and_nothing_is_stored(
    client: AsyncClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    overrides: dict[str, Any],
    field: str,
) -> None:
    fridge = await make_fridge()

    response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in(**overrides))

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "invalid_note", "field": field}}
    assert await count_notes(engine, fridge) == 0
