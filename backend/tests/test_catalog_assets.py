"""The editor's current catalog and compatibility with figures from earlier notes.

T9 (S13): OpenMoji stickers (hexcode ids such as `1F34B`) are gone from the catalog. New notes may
not use them; a note stored before still reads and shares, because only requests are validated.
"""

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncEngine

from app.domain import catalog
from tests.conftest import BuildClient, MakeFridge
from tests.test_history_api import as_of, ids
from tests.test_moderation_memories import PNG, FakeRenderer, renderer  # noqa: F401
from tests.test_notes_api import count_notes, insert_note, note_in, sticker

ASSETS = Path(catalog.__file__).with_name("catalog_assets.json")
D2_ASSETS = ASSETS.with_name("catalog_d2.json")

# The 40 OpenMoji stickers that notes pinned before T20 may carry, and the 8 shapes that stay valid.
OLD_STICKERS = (  # noqa: SIM905
    "1F34E 1F34A 1F34B 1F34C 1F349 1F347 1F353 1F352 1F351 1F34D 1F955 1F33D 1F966 1F345 "
    "1F9C0 1F95A 1F95B 1F35E 1F950 1F355 1F36A 1F370 1F9C1 1F36B 1F36D 1F366 1F369 1F36F "
    "2615 1F375 1F9C3 1F9CA 1F374 1F431 1F436 1F430 1F41D 1F338 1F308 1F496"
).split()
OLD_SHAPES = ["heart", "star", "flower", "sun", "cloud", "arrow", "circle", "smile"]
GROUPS = ["food", "kitchen", "animals", "nature", "sky", "hearts", "objects", "party"]


async def fetched(client: AsyncClient) -> dict[str, Any]:
    response = await client.get("/api/catalog")
    assert response.status_code == 200
    body: dict[str, Any] = response.json()
    return body


async def test_the_catalog_lists_d2_stickers_in_display_groups(client: AsyncClient) -> None:
    body = await fetched(client)

    groups = body["sticker_groups"]
    assert [g["key"] for g in groups] == GROUPS
    assert all(set(g) == {"key", "stickers"} and g["stickers"] for g in groups)
    flat = [hexcode for g in groups for hexcode in g["stickers"]]
    assert body["stickers"] == flat, "the flat list is the groups in display order"
    assert len(set(flat)) == len(flat), "no sticker sits in two groups"
    assert len(flat) == 168
    assert all(key.startswith("d2-") for key in flat)
    assert set(OLD_STICKERS).isdisjoint(flat)
    assert set(flat) == catalog.STICKER_IDS, "no hexcode id is valid any more"
    assert set(OLD_STICKERS).isdisjoint(catalog.STICKER_IDS)


async def test_the_catalog_lists_vadivam_shapes_and_keeps_the_old_keys_valid(
    client: AsyncClient,
) -> None:
    shapes = (await fetched(client))["shapes"]

    assert len(set(shapes)) == len(shapes) == 40
    assert all(key.startswith("d2-") for key in shapes)
    assert set(OLD_SHAPES) <= catalog.SHAPE_KEYS


def test_the_json_file_is_the_same_list_as_the_catalog_module() -> None:
    data = json.loads(ASSETS.read_text(encoding="utf-8"))

    assert set(data) == {"shapes"}, "the OpenMoji sticker list is gone from the file"
    shapes = data["shapes"]
    assert shapes["source"]["package"] == "@oreo-design/doodle-icons"
    assert shapes["source"]["license"] == "MIT"
    assert {s["key"]: s["icon"] for s in shapes["shapes"]} == catalog.LEGACY_SHAPE_ICONS
    d2 = json.loads(D2_ASSETS.read_text(encoding="utf-8"))
    assert d2["source"] == {"package": "@icons-d2/svg", "version": "0.1.0", "license": "MIT"}
    assert d2["shapes"] == list(catalog.SHAPES)
    assert d2["sticker_groups"] == {key: list(ids) for key, ids in catalog.STICKER_GROUPS}


def test_the_old_cloud_and_arrow_keys_map_to_the_library_icons() -> None:
    assert catalog.LEGACY_SHAPE_ICONS["cloud"] == "clouds"
    assert catalog.LEGACY_SHAPE_ICONS["arrow"] == "arrow-right"
    unchanged = ("heart", "star", "flower", "sun", "smile")
    assert all(catalog.LEGACY_SHAPE_ICONS[key] == key for key in unchanged)


def shape_payload(key: str) -> dict[str, Any]:
    drawing = {
        "strokes": [],
        "shapes": [
            {"shape": key, "x": 0.5, "y": 0.5, "size": 0.25, "rotation": 0, "color": "black"}
        ],
    }
    return note_in(texts=[], drawing=drawing, stickers=[])


@pytest.mark.parametrize("key", sorted(catalog.SHAPE_KEYS))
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
    everything = sorted(catalog.STICKER_IDS)

    for start in range(0, len(everything), catalog.STICKERS_MAX):
        batch = [sticker(id=h) for h in everything[start : start + catalog.STICKERS_MAX]]
        response = await client.post(
            f"/api/fridges/{fridge.slug}/notes", json=note_in(texts=[], stickers=batch)
        )
        assert response.status_code == 201, (batch, response.text)


@pytest.mark.parametrize(
    "hexcode", ["1F4A9", "1f34e", "1F34E-FE0F", "", "XYZ", "1F9FF", *OLD_STICKERS]
)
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
    assert set(flat) == catalog.STICKER_IDS
    assert set(catalog.SHAPES).union(catalog.LEGACY_SHAPE_ICONS) == catalog.SHAPE_KEYS


async def test_a_stored_note_with_an_old_sticker_still_lists_and_shares(
    build_client: BuildClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    renderer: FakeRenderer,  # noqa: F811
) -> None:
    fridge = await make_fridge()
    client = await build_client(share_renderer_url=renderer.url)
    root = f"/api/fridges/{fridge.slug}"
    old = [sticker(id="1F34B"), sticker(id="2615", x=0.25), sticker(id="d2-apple", x=0.75)]
    note = await insert_note(engine, fridge, stickers=old)
    assert "1F34B" not in catalog.STICKER_IDS

    listing = await client.get(f"{root}/notes")
    assert listing.status_code == 200, listing.text
    (listed,) = listing.json()["notes"]
    assert (listed["id"], listed["stickers"]) == (note, old)
    past = await as_of(client, fridge, datetime.now(UTC))
    assert ids(past) == [note]
    assert past.json()["notes"][0]["stickers"] == old
    view = await client.get(f"{root}/share/view", params={"note": note})
    assert view.status_code == 200, view.text
    assert view.json()["notes"][0]["stickers"] == old
    instant = await client.get(f"{root}/share/view", params={"at": datetime.now(UTC).isoformat()})
    assert [n["stickers"] for n in instant.json()["notes"]] == [old]
    metadata = await client.get(f"{root}/share/metadata", params={"note": note})
    assert metadata.status_code == 200, metadata.text
    image = await client.get(f"{root}/share/image", params={"note": note, "format": "wide"})
    assert image.status_code == 200, image.text
    assert image.content.startswith(PNG)
