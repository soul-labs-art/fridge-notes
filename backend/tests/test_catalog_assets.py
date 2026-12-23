"""T20 (S5, S30): the curated sticker catalog with groups and the doodle shape stamps."""

import json
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient

from app.domain import catalog
from tests.conftest import MakeFridge
from tests.test_notes_api import count_notes, note_in, sticker

ASSETS = Path(catalog.__file__).with_name("catalog_assets.json")

# The 40 stickers (and 8 shapes) that notes pinned before T20 may carry: they must stay valid.
OLD_STICKERS = (
    "1F34E 1F34A 1F34B 1F34C 1F349 1F347 1F353 1F352 1F351 1F34D 1F955 1F33D 1F966 1F345 "
    "1F9C0 1F95A 1F95B 1F35E 1F950 1F355 1F36A 1F370 1F9C1 1F36B 1F36D 1F366 1F369 1F36F "
    "2615 1F375 1F9C3 1F9CA 1F374 1F431 1F436 1F430 1F41D 1F338 1F308 1F496"
).split()
OLD_SHAPES = ["heart", "star", "flower", "sun", "cloud", "arrow", "circle", "smile"]
GROUPS = ["food", "kitchen", "animals", "nature", "sky", "hearts", "faces", "party"]


async def fetched(client: AsyncClient) -> dict[str, Any]:
    response = await client.get("/api/catalog")
    assert response.status_code == 200
    body: dict[str, Any] = response.json()
    return body


async def test_the_catalog_lists_about_150_stickers_in_display_groups(client: AsyncClient) -> None:
    body = await fetched(client)

    groups = body["sticker_groups"]
    assert [g["key"] for g in groups] == GROUPS
    assert all(set(g) == {"key", "stickers"} and g["stickers"] for g in groups)
    flat = [hexcode for g in groups for hexcode in g["stickers"]]
    assert body["stickers"] == flat, "the flat list is the groups in display order"
    assert len(set(flat)) == len(flat), "no sticker sits in two groups"
    assert 140 <= len(flat) <= 160
    assert set(OLD_STICKERS) <= set(flat), "stickers of old notes stay valid"
    assert all(h == h.upper() and h.replace("-", "").isalnum() for h in flat)


async def test_the_catalog_lists_the_doodle_shapes_and_keeps_the_old_keys(
    client: AsyncClient,
) -> None:
    shapes = (await fetched(client))["shapes"]

    assert shapes[: len(OLD_SHAPES)] == OLD_SHAPES
    assert 16 <= len(shapes) <= 24
    assert len(set(shapes)) == len(shapes)
    assert set(shapes) == set(catalog.SHAPE_ICONS)


def test_the_json_file_is_the_same_list_as_the_catalog_module() -> None:
    data = json.loads(ASSETS.read_text(encoding="utf-8"))

    stickers = data["stickers"]
    assert stickers["source"]["package"] == "openmoji"
    assert stickers["source"]["version"] == "17.0.0"
    assert stickers["source"]["license"] == "CC-BY-SA-4.0"
    assert [(g["key"], [s["hexcode"] for s in g["stickers"]]) for g in stickers["groups"]] == [
        (key, list(hexcodes)) for key, hexcodes in catalog.STICKER_GROUPS
    ]
    assert all(s["annotation"] for g in stickers["groups"] for s in g["stickers"])
    shapes = data["shapes"]
    assert shapes["source"]["package"] == "@oreo-design/doodle-icons"
    assert shapes["source"]["license"] == "MIT"
    assert {s["key"]: s["icon"] for s in shapes["shapes"]} == catalog.SHAPE_ICONS
    assert [s["key"] for s in shapes["shapes"]] == list(catalog.SHAPES)


def test_the_old_cloud_and_arrow_keys_map_to_the_library_icons() -> None:
    assert catalog.SHAPE_ICONS["cloud"] == "clouds"
    assert catalog.SHAPE_ICONS["arrow"] == "arrow-right"
    assert all(catalog.SHAPE_ICONS[key] == key for key in ("heart", "star", "flower", "sun", "smile"))


def shape_payload(key: str) -> dict[str, Any]:
    drawing = {
        "strokes": [],
        "shapes": [
            {"shape": key, "x": 0.5, "y": 0.5, "size": 0.25, "rotation": 0, "color": "black"}
        ],
    }
    return note_in(texts=[], drawing=drawing, stickers=[])


@pytest.mark.parametrize("key", catalog.SHAPES)
async def test_every_catalog_shape_is_accepted_when_pinned(
    client: AsyncClient, make_fridge: MakeFridge, key: str
) -> None:
    fridge = await make_fridge()

    response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=shape_payload(key))

    assert response.status_code == 201, response.text
    assert response.json()["drawing"]["shapes"][0]["shape"] == key


@pytest.mark.parametrize("key", ["hexagon", "Heart", "clouds", "arrow-right", "", "sparkle_heart"])
async def test_an_unknown_shape_key_is_rejected_and_nothing_is_stored(
    client: AsyncClient, make_fridge: MakeFridge, engine: Any, key: str
) -> None:
    fridge = await make_fridge()

    response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=shape_payload(key))

    assert response.status_code == 422
    assert response.json() == {
        "error": {"code": "invalid_note", "field": "drawing.shapes[0].shape"}
    }
    assert await count_notes(engine, fridge) == 0


async def test_every_sticker_of_every_group_is_accepted_when_pinned(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    everything = list(catalog.STICKERS)

    for start in range(0, len(everything), catalog.STICKERS_MAX):
        batch = [sticker(id=h) for h in everything[start : start + catalog.STICKERS_MAX]]
        response = await client.post(
            f"/api/fridges/{fridge.slug}/notes", json=note_in(texts=[], stickers=batch)
        )
        assert response.status_code == 201, (batch, response.text)


@pytest.mark.parametrize("hexcode", ["1F4A9", "1f34e", "1F34E-FE0F", "", "XYZ", "1F9FF"])
async def test_a_sticker_outside_the_catalog_is_rejected_and_nothing_is_stored(
    client: AsyncClient, make_fridge: MakeFridge, engine: Any, hexcode: str
) -> None:
    assert hexcode not in catalog.STICKER_IDS
    fridge = await make_fridge()

    response = await client.post(
        f"/api/fridges/{fridge.slug}/notes", json=note_in(stickers=[sticker(id=hexcode)])
    )

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "invalid_note", "field": "stickers[0].id"}}
    assert await count_notes(engine, fridge) == 0


def test_the_groups_hold_only_valid_ids_and_the_sets_match() -> None:
    flat = [h for _, group in catalog.STICKER_GROUPS for h in group]
    assert list(catalog.STICKERS) == flat
    assert catalog.STICKER_IDS == frozenset(flat)
    assert set(OLD_STICKERS) <= catalog.STICKER_IDS
    assert catalog.SHAPE_KEYS == frozenset(catalog.SHAPES)
