"""T3 (S2, L24): likes became stamps, small pixel-art marks placed on other people's notes.

Everything is read through HTTP and WebSocket. Storage is looked at only for what the contract
promises about it: a withdrawn note leaves no stamp behind, a stamper is forgotten after the
retention period, and one visitor never holds two active stamps on a note.
"""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.domain.catalog import STAMPS
from app.domain.entities import ScrubCounts
from tests.conftest import BuildClient, FridgeFixture, MakeFridge, NewFridge, Workers
from tests.test_history_api import as_of, ids
from tests.test_moderation_memories import FakeRenderer, hide, renderer  # noqa: F401
from tests.test_notes_api import NOTE_KEYS, insert_note, note_in
from tests.test_retention import PERIOD, Scrub, scrub  # noqa: F401
from tests.test_withdraw import rows_of, withdraw
from tests.ws_support import connect

HEART, STAR, SMILE, SPARKLES, SUN, COFFEE, MUSIC, GIFT = STAMPS
PAST_VIEW = {"error": {"code": "past_view_read_only"}}
NOT_FOUND = {"error": {"code": "note_not_found"}}


def visitor(n: int) -> dict[str, str]:
    return {"x-forwarded-for": f"198.51.100.{n}"}


def root(fridge: FridgeFixture) -> str:
    return f"/api/fridges/{fridge.slug}"


def mark(stamp: str = HEART, x: float = 0.25, y: float = 0.5) -> dict[str, Any]:
    return {"stamp": stamp, "x": x, "y": y}


async def pin(client: AsyncClient, fridge: FridgeFixture, author: int = 1) -> dict[str, Any]:
    response = await client.post(f"{root(fridge)}/notes", json=note_in(), headers=visitor(author))
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


async def put(
    client: AsyncClient,
    fridge: FridgeFixture,
    note: dict[str, Any] | str,
    who: int,
    body: Any = None,
    **query: str,
) -> Response:
    note_id = note if isinstance(note, str) else note["id"]
    return await client.put(
        f"{root(fridge)}/notes/{note_id}/stamp",
        json=mark() if body is None else body,
        params=query,
        headers=visitor(who),
    )


async def remove(
    client: AsyncClient, fridge: FridgeFixture, note: dict[str, Any], who: int, **query: str
) -> Response:
    return await client.delete(
        f"{root(fridge)}/notes/{note['id']}/stamp", params=query, headers=visitor(who)
    )


async def view(
    client: AsyncClient, fridge: FridgeFixture, who: int | None = None, **query: str
) -> list[dict[str, Any]]:
    response = await client.get(
        f"{root(fridge)}/notes", params=query, headers=None if who is None else visitor(who)
    )
    assert response.status_code == 200, response.text
    notes: list[dict[str, Any]] = response.json()["notes"]
    return notes


async def the_note(
    client: AsyncClient, fridge: FridgeFixture, who: int | None = None, **query: str
) -> dict[str, Any]:
    (note,) = await view(client, fridge, who, **query)
    return note


def keys_of(value: Any) -> set[str]:
    """Every object key anywhere in a JSON document."""
    if isinstance(value, dict):
        return set(value) | {key for item in value.values() for key in keys_of(item)}
    if isinstance(value, list):
        return {key for item in value for key in keys_of(item)}
    return set()


# --- place, replace, remove ------------------------------------------------------------------


async def test_a_visitor_places_replaces_and_removes_their_own_stamp(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)
    star = mark(STAR, 0.25, 0.75)
    assert set(note) == NOTE_KEYS | {"withdraw_key"}
    assert (note["stamps"], note["my_stamp"]) == ([], None)

    placed = await put(client, fridge, note, 2, star)

    assert (placed.status_code, placed.json()) == (200, {"stamps": [star], "my_stamp": star})
    mine = await the_note(client, fridge, 2)
    assert set(mine) == NOTE_KEYS
    assert (mine["stamps"], mine["my_stamp"]) == ([star], star)
    again = await put(client, fridge, note, 2, star)  # the same again changes nothing
    assert (again.status_code, again.json()) == (200, {"stamps": [star], "my_stamp": star})
    assert (await the_note(client, fridge, 2))["stamps"] == [star]

    smile = mark(SMILE, 0.5, 0.5)
    moved = await put(client, fridge, note, 2, smile)

    assert (moved.status_code, moved.json()) == (200, {"stamps": [smile], "my_stamp": smile})
    mine = await the_note(client, fridge, 2)
    assert (mine["stamps"], mine["my_stamp"]) == ([smile], smile)

    for _ in range(2):  # taking it off twice is the same as once
        gone = await remove(client, fridge, note, 2)
        assert (gone.status_code, gone.json()) == (200, {"stamps": [], "my_stamp": None})
    mine = await the_note(client, fridge, 2)
    assert (mine["stamps"], mine["my_stamp"]) == ([], None)


async def test_the_corners_of_the_note_are_valid_positions(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)

    for who, (x, y) in enumerate([(0, 0), (1, 1), (0.0, 1.0)], start=2):
        response = await put(client, fridge, note, who, mark(GIFT, x, y))
        assert response.status_code == 200, response.text
        assert response.json()["my_stamp"] == mark(GIFT, x, y)


async def test_the_pinner_can_stamp_their_own_note_and_every_catalog_stamp_is_accepted(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge, author=1)
    catalog = (await client.get("/api/catalog")).json()["stamps"]
    assert catalog == list(STAMPS)

    own = await put(client, fridge, note, 1, mark(COFFEE))
    assert own.status_code == 200
    for n, key in enumerate(catalog, start=10):
        assert (await put(client, fridge, note, n, mark(key))).status_code == 200, key


# --- what others see: at most 5, oldest first, never a count ---------------------------------


async def test_others_see_the_five_most_recent_stamps_oldest_first_and_never_a_count(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)
    placed = {n: mark(STAMPS[n % 8], n / 10, 0.5) for n in range(2, 9)}  # 7 visitors
    for n, stamp in placed.items():
        response = await put(client, fridge, note, n, stamp)
        assert response.status_code == 200, response.text
        assert set(response.json()) == {"stamps", "my_stamp"}
        assert len(response.json()["stamps"]) == min(len(placed), n - 1, 5)
        assert response.json()["my_stamp"] == stamp
        assert not any("count" in k or "like" in k for k in keys_of(response.json()))

    onlooker = await the_note(client, fridge, 50)
    assert onlooker["stamps"] == [placed[n] for n in range(4, 9)]
    assert onlooker["my_stamp"] is None
    assert not any("count" in k or "like" in k for k in keys_of(onlooker))

    # Moving a stamp is placing it again: it becomes the most recent one.
    moved = mark(MUSIC, 0.9, 0.9)
    assert (await put(client, fridge, note, 4, moved)).status_code == 200
    expected = [placed[5], placed[6], placed[7], placed[8], moved]
    assert (await the_note(client, fridge, 50))["stamps"] == expected
    # Removing one lets an older one come back, still oldest first.
    assert (await remove(client, fridge, note, 8)).status_code == 200
    expected = [placed[3], placed[5], placed[6], placed[7], moved]
    assert (await the_note(client, fridge, 50))["stamps"] == expected


async def test_my_stamp_belongs_to_the_visitor_even_when_it_is_not_among_the_five_shown(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)
    for n in range(2, 9):
        assert (await put(client, fridge, note, n, mark(SUN, n / 10, 0.5))).status_code == 200

    first = await the_note(client, fridge, 2)
    assert first["my_stamp"] == mark(SUN, 0.2, 0.5)
    assert mark(SUN, 0.2, 0.5) not in first["stamps"]
    assert (await the_note(client, fridge, 8))["my_stamp"] == mark(SUN, 0.8, 0.5)
    assert (await the_note(client, fridge, 99))["my_stamp"] is None
    assert (await the_note(client, fridge))["my_stamp"] is None  # anonymous and private
    anonymous = await client.get(f"{root(fridge)}/notes", headers=visitor(2))
    assert anonymous.headers["Cache-Control"] == "private, no-store"


async def test_a_stamp_is_on_one_note_only(client: AsyncClient, make_fridge: MakeFridge) -> None:
    fridge = await make_fridge()
    first, second = await pin(client, fridge, 1), await pin(client, fridge, 2)

    assert (await put(client, fridge, first, 3, mark(STAR))).status_code == 200

    notes = {n["id"]: n for n in await view(client, fridge, 3)}
    assert notes[first["id"]]["my_stamp"] == mark(STAR)
    assert (notes[second["id"]]["stamps"], notes[second["id"]]["my_stamp"]) == ([], None)


# --- the past is read-only ------------------------------------------------------------------


async def test_a_past_view_shows_the_stamps_active_then_and_rejects_writes(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)
    star, sun = mark(STAR, 0.25, 0.25), mark(SUN, 0.75, 0.75)
    await asyncio.sleep(0.05)
    before = datetime.now(UTC)
    await asyncio.sleep(0.05)
    assert (await put(client, fridge, note, 2, star)).status_code == 200
    await asyncio.sleep(0.05)
    with_star = datetime.now(UTC)
    await asyncio.sleep(0.05)
    assert (await put(client, fridge, note, 3, sun)).status_code == 200
    await asyncio.sleep(0.05)
    with_both = datetime.now(UTC)
    await asyncio.sleep(0.05)
    assert (await remove(client, fridge, note, 2)).status_code == 200
    await asyncio.sleep(0.05)
    after = datetime.now(UTC)

    for at, expected in [
        (before, []),
        (with_star, [star]),
        (with_both, [star, sun]),
        (after, [sun]),
    ]:
        past = await the_note(client, fridge, 2, at=at.isoformat())
        assert past["stamps"] == expected, at
        assert past["my_stamp"] is None  # a past view is the same for everyone
        assert set(past) == NOTE_KEYS
    assert (await the_note(client, fridge, 2))["stamps"] == [sun]
    assert ids(await as_of(client, fridge, with_both)) == [note["id"]]

    current = await view(client, fridge, 3)
    for rejected in (
        await put(client, fridge, note, 4, mark(GIFT), at=with_both.isoformat()),
        await put(client, fridge, note, 4, mark(GIFT), at="not-a-date"),
        await remove(client, fridge, note, 3, at=with_both.isoformat()),
    ):
        assert (rejected.status_code, rejected.json()) == (409, PAST_VIEW)
    assert await view(client, fridge, 3) == current  # nothing changed


# --- strict validation ------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"stamp": "skull", "x": 0.5, "y": 0.5}, "stamp"),
        ({"stamp": "", "x": 0.5, "y": 0.5}, "stamp"),
        ({"stamp": "Heart", "x": 0.5, "y": 0.5}, "stamp"),
        ({"stamp": 7, "x": 0.5, "y": 0.5}, "stamp"),
        ({"x": 0.5, "y": 0.5}, "stamp"),
        ({"stamp": HEART, "x": 1.01, "y": 0.5}, "x"),
        ({"stamp": HEART, "x": -0.01, "y": 0.5}, "x"),
        ({"stamp": HEART, "x": "0.5", "y": 0.5}, "x"),
        ({"stamp": HEART, "x": None, "y": 0.5}, "x"),
        ({"stamp": HEART, "x": 0.5, "y": 1.5}, "y"),
        ({"stamp": HEART, "x": 0.5, "y": -3}, "y"),
        ({"stamp": HEART, "x": 0.5}, "y"),
        ({"stamp": HEART, "x": 0.5, "y": 0.5, "note": "x"}, "note"),
    ],
)
async def test_an_unknown_stamp_or_an_out_of_range_position_is_rejected_and_nothing_changes(
    client: AsyncClient, make_fridge: MakeFridge, body: dict[str, Any], field: str
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)
    star = mark(STAR, 0.25, 0.75)
    assert (await put(client, fridge, note, 2, star)).status_code == 200
    before = await view(client, fridge, 2)

    for who in (2, 3):  # one who has a stamp and one who has none
        rejected = await put(client, fridge, note, who, body)
        assert rejected.status_code == 422, rejected.text
        assert rejected.json() == {"error": {"code": "invalid_note", "field": field}}

    assert await view(client, fridge, 2) == before
    assert (await the_note(client, fridge, 3))["my_stamp"] is None


async def test_a_body_that_is_not_json_or_is_missing_is_rejected(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)
    url = f"{root(fridge)}/notes/{note['id']}/stamp"

    for content in (b"{", b"[]", b"null", b""):
        response = await client.put(
            url, content=content, headers=visitor(2) | {"content-type": "application/json"}
        )
        assert response.status_code == 422, content
        assert response.json()["error"]["code"] == "invalid_note"
    assert (await the_note(client, fridge, 2))["my_stamp"] is None


# --- which notes take stamps ------------------------------------------------------------------


async def test_a_stamp_needs_a_note_that_is_on_the_fridge(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    now = datetime.now(UTC)
    fallen = await insert_note(engine, fridge, status="fallen", fell_at=now - timedelta(hours=1))
    expired = await insert_note(engine, fridge, expires_at=now - timedelta(hours=1))
    elsewhere = await pin(client, await make_fridge())
    for target in (
        "4a1f3f0e-0000-4000-8000-000000000000",
        "not-a-uuid",
        fallen,
        expired,
        elsewhere["id"],
    ):
        for method in ("PUT", "DELETE"):
            response = await client.request(
                method,
                f"{root(fridge)}/notes/{target}/stamp",
                json=mark() if method == "PUT" else None,
                headers=visitor(2),
            )
            assert (response.status_code, response.json()) == (404, NOT_FOUND), (method, target)

    gone = await client.put(
        "/api/fridges/nope/notes/4a1f3f0e-0000-4000-8000-000000000000/stamp", json=mark()
    )
    assert (gone.status_code, gone.json()) == (404, {"error": {"code": "fridge_not_found"}})


async def test_a_note_hidden_by_moderation_takes_its_stamps_out_of_every_view(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)
    other = await pin(client, fridge, 2)
    assert (await put(client, fridge, note, 3, mark(STAR))).status_code == 200
    assert (await put(client, fridge, other, 3, mark(SUN))).status_code == 200
    at = datetime.now(UTC)

    await hide(client, fridge, note["id"])

    assert [n["id"] for n in await view(client, fridge, 3)] == [other["id"]]
    assert ids(await as_of(client, fridge, at)) == [other["id"]]
    card = await client.get(f"{root(fridge)}/share/view", params={"note": note["id"]})
    assert (card.status_code, card.json()) == (404, NOT_FOUND)
    for method in ("PUT", "DELETE"):
        response = await client.request(
            method,
            f"{root(fridge)}/notes/{note['id']}/stamp",
            json=mark() if method == "PUT" else None,
            headers=visitor(3),
        )
        assert (response.status_code, response.json()) == (404, NOT_FOUND)
    assert (await the_note(client, fridge, 3))["my_stamp"] == mark(SUN)


# --- abuse limit ------------------------------------------------------------------------------


async def test_the_limiter_counts_every_change_but_allows_repeating_what_is_already_so(
    build_client: BuildClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    client = await build_client(trusted_proxy_hops=1, stamps_per_hour=3)
    note = await pin(client, fridge)
    first, second, third = mark(STAR), mark(SUN, 0.5, 0.5), mark(COFFEE, 0.125, 0.25)
    fourth = mark(GIFT, 0.75, 0.75)
    assert (await put(client, fridge, note, 2, first)).status_code == 200  # placing is a change
    assert (await put(client, fridge, note, 2, second)).status_code == 200  # so is moving it
    assert (await put(client, fridge, note, 2, third)).status_code == 200  # once, not twice
    assert (await put(client, fridge, note, 2, third)).status_code == 200  # repeating is none
    before = await view(client, fridge, 2)

    limited = await put(client, fridge, note, 2, fourth)

    assert limited.status_code == 429
    retry_after = int(limited.headers["Retry-After"])
    assert 0 < retry_after <= 3600
    assert limited.json() == {"error": {"code": "rate_limited", "retry_after": retry_after}}
    assert (await remove(client, fridge, note, 2)).status_code == 429
    assert await view(client, fridge, 2) == before  # nothing changed
    assert (await the_note(client, fridge, 2))["my_stamp"] == third
    other = await put(client, fridge, note, 3, fourth)  # the limit is each visitor's own
    assert other.status_code == 200
    assert (await remove(client, fridge, note, 4)).status_code == 200  # nothing to remove


# --- realtime ---------------------------------------------------------------------------------


def test_stamps_fan_out_to_every_worker_without_my_stamp(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    base = f"/api/fridges/{fridge.slug}/notes"
    note = a.post(base, json=note_in(), headers=visitor(1)).json()
    star, sun, gift = mark(STAR, 0.25, 0.75), mark(SUN, 0.5, 0.5), mark(GIFT, 0.125, 0.5)
    endpoint = f"{base}/{note['id']}/stamp"

    def expect(*stamps: dict[str, Any]) -> None:
        for socket in (on_a, on_b):
            message = socket.recv_type("note.stamps")
            assert message == {"type": "note.stamps", "id": note["id"], "stamps": list(stamps)}

    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()
        assert a.put(endpoint, json=star, headers=visitor(2)).status_code == 200
        expect(star)
        assert b.put(endpoint, json=sun, headers=visitor(3)).status_code == 200
        expect(star, sun)
        assert a.put(endpoint, json=gift, headers=visitor(2)).status_code == 200  # moved
        expect(sun, gift)
        assert a.put(endpoint, json=gift, headers=visitor(2)).status_code == 200  # repeated
        assert (
            a.put(endpoint, json=mark(MUSIC), headers=visitor(2), params={"at": "x"}).status_code
            == 409
        )
        assert on_a.collect(0.5) == [] and on_b.collect(0.1) == []
        assert b.delete(endpoint, headers=visitor(2)).status_code == 200
        expect(sun)
        assert a.delete(endpoint, headers=visitor(2)).status_code == 200  # nothing to remove
        assert on_a.collect(0.5) == []
        # The pinned note, read afterwards, carries the same two fields as every other read.
        assert a.get(base, headers=visitor(3)).json()["notes"][0]["my_stamp"] == sun


# --- the share cards carry them too -----------------------------------------------------------


async def test_share_data_carries_stamps_at_that_instant_and_no_personal_view(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)
    await asyncio.sleep(0.05)
    before = datetime.now(UTC)
    await asyncio.sleep(0.05)
    star = mark(STAR, 0.25, 0.75)
    assert (await put(client, fridge, note, 2, star)).status_code == 200

    card = await client.get(
        f"{root(fridge)}/share/view", params={"note": note["id"]}, headers=visitor(2)
    )
    old = await client.get(f"{root(fridge)}/share/view", params={"at": before.isoformat()})

    assert set(card.json()["notes"][0]) == NOTE_KEYS
    assert (card.json()["notes"][0]["stamps"], card.json()["notes"][0]["my_stamp"]) == (
        [star],
        None,
    )
    assert (old.json()["notes"][0]["stamps"], old.json()["notes"][0]["my_stamp"]) == ([], None)
    assert not any("count" in k or "like" in k for k in keys_of(card.json()))


async def test_a_cached_share_image_is_drawn_again_when_a_stamp_changes(
    build_client: BuildClient,
    make_fridge: MakeFridge,
    renderer: FakeRenderer,  # noqa: F811
) -> None:
    fridge = await make_fridge()
    client = await build_client(trusted_proxy_hops=1, share_renderer_url=renderer.url)
    note = await pin(client, fridge)
    card = {"note": note["id"], "format": "wide"}
    url = f"{root(fridge)}/share/image"

    first = await client.get(url, params=card)
    again = await client.get(url, params=card)
    assert again.content == first.content and renderer.renders == 1  # from the cache

    assert (await put(client, fridge, note, 2, mark(STAR))).status_code == 200
    stamped = await client.get(url, params=card)
    assert stamped.status_code == 200 and stamped.content != first.content
    assert renderer.renders == 2

    assert (await put(client, fridge, note, 2, mark(STAR))).status_code == 200  # nothing changed
    assert (await client.get(url, params=card)).content == stamped.content
    assert renderer.renders == 2


# --- the likes are gone -----------------------------------------------------------------------


async def test_the_like_contract_is_gone(client: AsyncClient, make_fridge: MakeFridge) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)

    for method in ("PUT", "DELETE"):
        response = await client.request(method, f"{root(fridge)}/notes/{note['id']}/like")
        assert response.status_code == 404, method
    shown = (await client.get(f"{root(fridge)}/notes")).json()
    assert not {"like_count", "liked"} & keys_of(shown)
    assert not {"like_count", "liked"} & keys_of(note)


# --- concurrency ------------------------------------------------------------------------------


async def test_concurrent_puts_from_one_visitor_leave_exactly_one_active_stamp(
    build_client: BuildClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    a, b = await build_client(trusted_proxy_hops=1), await build_client(trusted_proxy_hops=1)
    note = await pin(a, fridge)

    same = await asyncio.gather(*(put(a, fridge, note, 2, mark(STAR)) for _ in range(8)))
    assert all(r.status_code == 200 and r.json()["my_stamp"] == mark(STAR) for r in same)
    assert (await the_note(a, fridge, 2))["stamps"] == [mark(STAR)]

    # Different stamps at once, through two apps (two workers) on one database.
    keys = [mark(STAMPS[n], n / 8, 0.5) for n in range(8)]
    clients = [a, b] * 4
    results = await asyncio.gather(
        *(put(client, fridge, note, 2, body) for client, body in zip(clients, keys, strict=True))
    )

    assert [r.status_code for r in results] == [200] * 8
    final = await the_note(a, fridge, 2)
    assert len(final["stamps"]) == 1
    assert final["my_stamp"] == final["stamps"][0] and final["my_stamp"] in keys
    async with engine.connect() as conn:
        active = await conn.execute(
            text("SELECT count(*) FROM note_stamps WHERE note_id = :id AND removed_at IS NULL"),
            {"id": note["id"]},
        )
    assert active.scalar_one() == 1

    # Concurrent removal and placement end in one of the two states, never two stamps.
    mixed = await asyncio.gather(
        *(
            [remove(a, fridge, note, 2) for _ in range(3)]
            + [put(b, fridge, note, 2, mark(GIFT)) for _ in range(3)]
        )
    )
    assert [r.status_code for r in mixed] == [200] * 6
    assert len((await the_note(a, fridge, 2))["stamps"]) <= 1


# --- withdrawal -------------------------------------------------------------------------------


async def test_a_withdrawn_note_takes_its_stamps_with_it_and_other_notes_keep_theirs(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    mine, other = await pin(client, fridge), await pin(client, fridge, 2)
    for who in (3, 4):
        assert (await put(client, fridge, mine, who, mark(HEART, who / 10, 0.5))).status_code == 200
    assert (await put(client, fridge, mine, 3, mark(STAR))).status_code == 200  # a replaced one
    assert (await put(client, fridge, other, 3, mark(SUN))).status_code == 200
    assert await rows_of(engine, "note_stamps", mine["id"]) == 3  # history included

    response = await withdraw(client, fridge, mine["id"], mine["withdraw_key"])

    assert response.status_code == 204
    assert await rows_of(engine, "note_stamps", mine["id"]) == 0
    assert await rows_of(engine, "note_stamps", other["id"]) == 1
    assert [n["id"] for n in await view(client, fridge, 3)] == [other["id"]]
    assert (await the_note(client, fridge, 3))["my_stamp"] == mark(SUN)


# --- retention --------------------------------------------------------------------------------


async def age_stamps(engine: AsyncEngine, note_id: str, days: int) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "UPDATE note_stamps SET created_at = created_at - make_interval(days => :d), "
                "removed_at = removed_at - make_interval(days => :d) WHERE note_id = :id"
            ),
            {"d": days, "id": note_id},
        )


async def hashed(engine: AsyncEngine, note_id: str) -> int:
    async with engine.connect() as conn:
        found = await conn.execute(
            text(
                "SELECT count(*) FROM note_stamps WHERE note_id = :id AND stamper_hash IS NOT NULL"
            ),
            {"id": note_id},
        )
        return int(found.scalar_one())


async def test_the_stamper_is_forgotten_after_the_retention_period_but_the_stamp_stays(
    client: AsyncClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    scrub: Scrub,  # noqa: F811
) -> None:
    fridge = await make_fridge()
    old, fresh = await pin(client, fridge), await pin(client, fridge, 2)
    star = mark(STAR, 0.25, 0.75)
    assert (await put(client, fridge, old, 3, star)).status_code == 200
    assert (await put(client, fridge, old, 4, mark(SUN))).status_code == 200
    assert (await remove(client, fridge, old, 4)).status_code == 200  # history, no longer active
    assert (await put(client, fridge, fresh, 3, mark(GIFT))).status_code == 200
    await age_stamps(engine, old["id"], PERIOD.days + 1)
    seen = await view(client, fridge, 3)
    assert [n["id"] for n in seen] == [old["id"], fresh["id"]]

    counts = await scrub()

    assert isinstance(counts, ScrubCounts) and counts.stamps_cleared == 2
    assert (await hashed(engine, old["id"]), await hashed(engine, fresh["id"])) == (0, 1)
    # The stamps stay where they were; only whose they were is forgotten.
    after = await view(client, fridge, 3)
    assert [n["stamps"] for n in after] == [n["stamps"] for n in seen] == [[star], [mark(GIFT)]]
    assert (after[0]["my_stamp"], after[1]["my_stamp"]) == (None, mark(GIFT))
    # Nobody can change a forgotten stamp, so a new one from the same visitor is one more stamp.
    smile = mark(SMILE)
    assert (await put(client, fridge, old, 3, smile)).status_code == 200
    (old_now, _) = await view(client, fridge, 3)
    assert (old_now["stamps"], old_now["my_stamp"]) == ([star, smile], smile)
    again = await scrub()
    assert again is not None and again.stamps_cleared == 0
