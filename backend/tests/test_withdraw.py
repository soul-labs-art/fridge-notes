"""T2a (S7): a person withdraws their own note with the key returned when they pinned it.

Everything is read through HTTP and WebSocket. Storage is looked at only for what the contract
promises about it: the key is kept as its SHA-256, and a withdrawal leaves no row hanging from the
note.
"""

import hashlib
import re
from datetime import UTC, datetime
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from httpx import AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker
from starlette.testclient import TestClient

from app.config import get_settings
from app.domain.catalog import STAMPS
from app.infrastructure.retention_store import PgRetentionStore
from tests.conftest import BuildClient, EventLog, FridgeFixture, MakeFridge, NewFridge, Workers
from tests.test_history_api import as_of, calendar_of, ids
from tests.test_moderation_memories import FakeRenderer, hide, renderer, today_count  # noqa: F401
from tests.test_note_texts_migration import BACKEND, scratch_url, sql  # noqa: F401
from tests.test_notes_api import count_notes, insert_note, note_in
from tests.ws_support import connect, new_visitor_ip
from tests.ws_support import pin as pin_over_http

NOT_YOURS = {"error": {"code": "not_your_note"}}
NOT_FOUND = {"error": {"code": "note_not_found"}}
URL_SAFE = re.compile(r"[A-Za-z0-9_-]{43,}")


def root(fridge: FridgeFixture | str) -> str:
    return f"/api/fridges/{fridge if isinstance(fridge, str) else fridge.slug}"


async def pin(client: AsyncClient, fridge: FridgeFixture) -> dict[str, Any]:
    response = await client.post(f"{root(fridge)}/notes", json=note_in())
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


def pin_keyed(client: TestClient, slug: str) -> dict[str, Any]:
    """Pin through a worker; the answer carries the withdrawal key, unlike `ws_support.pin_ok`."""
    response = pin_over_http(client, slug)
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


async def withdraw(
    client: AsyncClient,
    fridge: FridgeFixture | str,
    note_id: str,
    key: str | None,
    **headers: str,
) -> Response:
    if key is not None:
        headers["X-Withdraw-Key"] = key
    return await client.delete(f"{root(fridge)}/notes/{note_id}", headers=headers)


async def listed(client: AsyncClient, fridge: FridgeFixture) -> list[dict[str, Any]]:
    notes: list[dict[str, Any]] = (await client.get(f"{root(fridge)}/notes")).json()["notes"]
    return notes


async def rows_of(engine: AsyncEngine, table: str, note_id: str) -> int:
    async with engine.connect() as conn:
        found = await conn.execute(
            text(f"SELECT count(*) FROM {table} WHERE note_id = :id"), {"id": note_id}
        )
        return int(found.scalar_one())


# --- the key is returned once ------------------------------------------------------------------


async def test_pinning_returns_a_distinct_url_safe_key_that_no_read_ever_shows(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    first, second = await pin(client, fridge), await pin(client, fridge)

    keys = [first.pop("withdraw_key"), second.pop("withdraw_key")]
    assert all(URL_SAFE.fullmatch(key) for key in keys)  # at least 32 random bytes
    assert keys[0] != keys[1]

    at = datetime.now(UTC).isoformat()
    reads = [
        await client.get(f"{root(fridge)}/notes"),
        await client.get(f"{root(fridge)}/notes", params={"at": at}),
        await client.get(f"{root(fridge)}/share/view", params={"at": at}),
        await client.get(f"{root(fridge)}/share/view", params={"note": first["id"]}),
        await client.get(f"{root(fridge)}/share/metadata", params={"note": first["id"]}),
    ]
    for read in reads:
        assert read.status_code == 200
        assert "withdraw" not in read.text
        assert not any(key in read.text for key in keys)
    assert (await listed(client, fridge)) == [first, second]


async def test_only_the_hash_of_the_key_is_stored(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)

    async with engine.connect() as conn:
        row = (
            await conn.execute(
                text(
                    "SELECT withdraw_key_hash, to_jsonb(notes)::text AS everything FROM notes "
                    "WHERE id = :id"
                ),
                {"id": note["id"]},
            )
        ).one()
    assert bytes(row.withdraw_key_hash) == hashlib.sha256(note["withdraw_key"].encode()).digest()
    assert note["withdraw_key"] not in row.everything


# --- withdrawing -------------------------------------------------------------------------------


async def test_the_right_key_withdraws_the_note_from_every_view_and_leaves_the_others(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    kept, mine = await pin(client, fridge), await pin(client, fridge)
    before = datetime.now(UTC)
    month = f"{before:%Y-%m}"
    assert ids(await as_of(client, fridge, before)) == [kept["id"], mine["id"]]
    assert today_count(await calendar_of(client, fridge, month)) == 2
    assert (await client.get(root(fridge))).json()["visible_count"] == 2

    response = await withdraw(client, fridge, mine["id"], mine["withdraw_key"])

    assert (response.status_code, response.content) == (204, b"")
    kept.pop("withdraw_key")
    assert await listed(client, fridge) == [kept]
    # An instant before the withdrawal, and now: it leaves the memories too.
    assert ids(await as_of(client, fridge, before)) == [kept["id"]]
    assert ids(await as_of(client, fridge, datetime.now(UTC))) == [kept["id"]]
    assert today_count(await calendar_of(client, fridge, month)) == 1
    for at in (before, datetime.now(UTC)):
        view = await client.get(f"{root(fridge)}/share/view", params={"at": at.isoformat()})
        assert [n["id"] for n in view.json()["notes"]] == [kept["id"]]
    for endpoint in ("view", "metadata", "image"):
        gone = await client.get(f"{root(fridge)}/share/{endpoint}", params={"note": mine["id"]})
        assert (gone.status_code, gone.json()) == (404, NOT_FOUND), endpoint
    # Room is freed, and nothing is left of it.
    assert (await client.get(root(fridge))).json()["visible_count"] == 1
    assert await count_notes(engine, fridge) == 1
    assert (await client.delete(f"{root(fridge)}/notes/{mine['id']}/stamp")).status_code == 404


async def test_a_withdrawn_note_takes_its_stamps_and_reports_with_it(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)
    other = await pin(client, fridge)
    for n in (1, 2):
        stamped = await client.put(
            f"{root(fridge)}/notes/{note['id']}/stamp",
            json={"stamp": STAMPS[0], "x": 0.25, "y": 0.5},
            headers={"X-Forwarded-For": f"192.0.2.{n}"},
        )
        assert stamped.status_code == 200
    reported = await client.post(
        f"{root(fridge)}/notes/{note['id']}/reports", headers={"X-Forwarded-For": "192.0.2.9"}
    )
    assert reported.status_code == 202
    assert (
        await rows_of(engine, "note_stamps", note["id"]),
        await rows_of(engine, "note_reports", note["id"]),
    ) == (2, 1)
    other_stamp = await client.put(
        f"{root(fridge)}/notes/{other['id']}/stamp",
        json={"stamp": STAMPS[0], "x": 0.25, "y": 0.5},
        headers={"X-Forwarded-For": "192.0.2.1"},
    )
    assert other_stamp.status_code == 200

    response = await withdraw(client, fridge, note["id"], note["withdraw_key"])

    assert response.status_code == 204
    assert (
        await rows_of(engine, "note_stamps", note["id"]),
        await rows_of(engine, "note_reports", note["id"]),
    ) == (0, 0)
    assert await rows_of(engine, "note_stamps", other["id"]) == 1  # another note's stamps stay


async def test_a_withdrawn_note_frees_room_so_the_next_pin_drops_nothing(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge(capacity=2)
    first, second = await pin(client, fridge), await pin(client, fridge)
    assert (await client.get(root(fridge))).json()["visible_count"] == 2

    assert (await withdraw(client, fridge, first["id"], first["withdraw_key"])).status_code == 204
    assert (await client.get(root(fridge))).json()["visible_count"] == 1
    third = await pin(client, fridge)

    assert [n["id"] for n in await listed(client, fridge)] == [second["id"], third["id"]]
    assert await count_notes(engine, fridge, "fallen") == 0


async def test_a_note_that_fell_or_expired_can_still_be_withdrawn_and_leaves_the_memories(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge(capacity=1)
    fallen = await pin(client, fridge)
    await pin(client, fridge)  # the first one falls off the fridge
    instant = datetime.now(UTC)
    assert fallen["id"] in ids(await as_of(client, fridge, fallen["created_at"]))

    response = await withdraw(client, fridge, fallen["id"], fallen["withdraw_key"])

    assert response.status_code == 204
    assert fallen["id"] not in ids(await as_of(client, fridge, fallen["created_at"]))
    assert fallen["id"] not in ids(await as_of(client, fridge, instant))
    assert today_count(await calendar_of(client, fridge, f"{instant:%Y-%m}")) == 1


# --- refusals ----------------------------------------------------------------------------------


async def test_a_wrong_missing_or_foreign_key_is_refused_and_nothing_changes(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    mine, theirs = await pin(client, fridge), await pin(client, fridge)
    seen_before = await listed(client, fridge)
    guesses = [None, "", "wrong", mine["withdraw_key"][:-1], theirs["withdraw_key"]]

    for guess in guesses:
        response = await withdraw(client, fridge, mine["id"], guess)
        assert (response.status_code, response.json()) == (403, NOT_YOURS), guess

    assert await listed(client, fridge) == seen_before
    assert await count_notes(engine, fridge) == 2
    # The right key still works afterwards.
    assert (await withdraw(client, fridge, mine["id"], mine["withdraw_key"])).status_code == 204


async def test_a_note_without_a_key_cannot_be_withdrawn(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    legacy = await insert_note(engine, fridge)  # pinned before keys existed: no key hash
    pinned = await pin(client, fridge)
    seen_before = await listed(client, fridge)

    for guess in (None, "", pinned["withdraw_key"], "null", "None"):
        response = await withdraw(client, fridge, legacy, guess)
        assert (response.status_code, response.json()) == (403, NOT_YOURS), guess

    assert await listed(client, fridge) == seen_before
    assert [n["id"] for n in seen_before] == [legacy, pinned["id"]]


async def test_an_unknown_hidden_or_misplaced_note_is_not_found_and_a_note_goes_only_once(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge, other = await make_fridge(), await make_fridge()
    note, flagged = await pin(client, fridge), await pin(client, fridge)
    await hide(client, fridge, flagged["id"])
    unknown = "6f1d1b0e-0000-4000-8000-000000000000"

    for note_id, slug in (
        (unknown, fridge.slug),
        ("not-a-uuid", fridge.slug),
        (flagged["id"], fridge.slug),  # taken down by moderation: not on the fridge
        (note["id"], other.slug),  # another fridge
    ):
        response = await withdraw(client, slug, note_id, note["withdraw_key"])
        assert (response.status_code, response.json()) == (404, NOT_FOUND), (note_id, slug)
    missing = await withdraw(client, "no-such-fridge", note["id"], note["withdraw_key"])
    assert (missing.status_code, missing.json()) == (404, {"error": {"code": "fridge_not_found"}})
    assert [n["id"] for n in await listed(client, fridge)] == [note["id"]]

    assert (await withdraw(client, fridge, note["id"], note["withdraw_key"])).status_code == 204
    again = await withdraw(client, fridge, note["id"], note["withdraw_key"])
    assert (again.status_code, again.json()) == (404, NOT_FOUND)


# --- what others see live ----------------------------------------------------------------------


async def test_a_withdrawal_is_announced_once_and_a_refusal_announces_nothing(
    client: AsyncClient, make_fridge: MakeFridge, events: EventLog
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)

    await withdraw(client, fridge, note["id"], "wrong")
    await events.settle()
    assert [type(e).__name__ for e in events] == ["NotePinned"]

    await withdraw(client, fridge, note["id"], note["withdraw_key"])
    await withdraw(client, fridge, note["id"], note["withdraw_key"])
    await events.settle()
    assert [type(e).__name__ for e in events] == ["NotePinned", "NoteWithdrawn"]


def test_note_withdrawn_reaches_the_sockets_of_every_worker_and_only_after_the_commit(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    url = f"/api/fridges/{fridge.slug}/notes"
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()
        mine, other = pin_keyed(a, fridge.slug), pin_keyed(a, fridge.slug)
        for socket in (on_a, on_b):
            socket.recv_type("note.pinned")
            socket.recv_type("note.pinned")

        refused = b.delete(f"{url}/{mine['id']}", headers={"X-Withdraw-Key": "wrong"})
        assert refused.status_code == 403
        for socket in (on_a, on_b):
            assert socket.collect(0.4) == []

        done = b.delete(f"{url}/{mine['id']}", headers={"X-Withdraw-Key": mine["withdraw_key"]})
        assert done.status_code == 204
        for socket in (on_a, on_b):
            assert socket.recv_type("note.withdrawn") == {
                "type": "note.withdrawn",
                "id": mine["id"],
            }
            assert socket.collect(0.3) == []
        remaining = a.get(url).json()["notes"]
        assert [n["id"] for n in remaining] == [other["id"]]


def test_a_withdrawal_reaches_a_socket_only_of_its_own_fridge(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge, elsewhere = new_fridge(), new_fridge()
    a, b = workers(), workers()
    with connect(b, elsewhere.slug) as stranger, connect(b, fridge.slug) as neighbour:
        stranger.joined()
        neighbour.joined()
        mine = pin_keyed(a, fridge.slug)
        neighbour.recv_type("note.pinned")

        done = a.delete(
            f"/api/fridges/{fridge.slug}/notes/{mine['id']}",
            headers={"X-Withdraw-Key": mine["withdraw_key"], "X-Forwarded-For": new_visitor_ip()},
        )

        assert done.status_code == 204
        assert neighbour.recv_type("note.withdrawn")["id"] == mine["id"]
        assert stranger.collect(0.4) == []


# --- the rest of the product keeps working -----------------------------------------------------


async def test_a_cached_share_image_of_the_fridge_is_drawn_again_after_a_withdrawal(
    build_client: BuildClient,
    make_fridge: MakeFridge,
    renderer: FakeRenderer,  # noqa: F811
) -> None:
    fridge = await make_fridge()
    client = await build_client(trusted_proxy_hops=1, share_renderer_url=renderer.url)
    notes = []
    for n in (1, 2):
        response = await client.post(
            f"{root(fridge)}/notes", json=note_in(), headers={"x-forwarded-for": f"192.0.2.{n}"}
        )
        notes.append(response.json())
    at = {"at": datetime.now(UTC).isoformat(), "format": "wide"}
    instant = await client.get(f"{root(fridge)}/share/image", params=at)
    again = await client.get(f"{root(fridge)}/share/image", params=at)
    single = await client.get(
        f"{root(fridge)}/share/image", params={"note": notes[1]["id"], "format": "wide"}
    )
    assert (instant.status_code, again.status_code, single.status_code) == (200, 200, 200)
    assert again.content == instant.content and renderer.renders == 2

    done = await withdraw(client, fridge, notes[1]["id"], notes[1]["withdraw_key"])
    assert done.status_code == 204

    renders = renderer.renders
    after = await client.get(f"{root(fridge)}/share/image", params=at)
    assert after.status_code == 200
    assert after.content != instant.content  # drawn again, without the withdrawn note
    assert renderer.renders == renders + 1
    gone = await client.get(
        f"{root(fridge)}/share/image", params={"note": notes[1]["id"], "format": "wide"}
    )
    assert gone.status_code == 404
    assert renderer.renders == renders + 1


async def test_a_note_can_be_withdrawn_after_the_retention_scrub_forgot_who_pinned_it(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)

    scrubbed = await PgRetentionStore(async_sessionmaker(engine)).scrub(datetime.now(UTC))

    assert scrubbed is not None and scrubbed.authors_cleared >= 1
    async with engine.connect() as conn:
        author = await conn.execute(
            text("SELECT author_hash FROM notes WHERE id = :id"), {"id": note["id"]}
        )
        assert author.scalar_one() is None
    assert (await withdraw(client, fridge, note["id"], note["withdraw_key"])).status_code == 204
    assert await listed(client, fridge) == []


# --- migration 0009 ----------------------------------------------------------------------------


def test_migration_0009_adds_a_nullable_key_hash_and_goes_down_and_up_again(
    scratch_url: str,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DATABASE_URL", scratch_url)
    monkeypatch.setenv("IP_HASH_SECRET", "a-long-enough-secret-value")
    get_settings.cache_clear()
    config = Config()  # no ini file: env.py would otherwise silence the loggers of the whole run
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    columns = "SELECT column_name FROM information_schema.columns WHERE table_name = 'notes'"
    try:
        command.upgrade(config, "0008_paper_shapes")
        fridge_id = sql(scratch_url, "SELECT id FROM fridges WHERE slug = 'global'")[0][0]
        old = sql(
            scratch_url,
            "INSERT INTO notes (id, fridge_id, texts, paper, paper_shape, x, y, rotation, drawing, "
            "stickers, author_hash, status, report_count, created_at, expires_at) "
            "VALUES (gen_random_uuid(), :fridge, CAST('[]' AS jsonb), 'yellow', 'square', 0.5, "
            "0.5, 0, CAST('{\"strokes\":[],\"shapes\":[]}' AS jsonb), CAST('[]' AS jsonb), NULL, "
            "CAST('visible' AS note_status), 0, now(), now() + interval '7 days') RETURNING id",
            fridge=fridge_id,
        )[0][0]
        assert "withdraw_key_hash" not in {r[0] for r in sql(scratch_url, columns)}

        command.upgrade(config, "head")

        assert sql(scratch_url, "SELECT withdraw_key_hash FROM notes WHERE id = :id", id=old) == [
            (None,)
        ]
        assert "withdraw_key_hash" in {r[0] for r in sql(scratch_url, columns)}
        sql(
            scratch_url,
            "UPDATE notes SET withdraw_key_hash = decode(repeat('ab', 32), 'hex') WHERE id = :id",
            id=old,
        )

        command.downgrade(config, "0008_paper_shapes")

        assert "withdraw_key_hash" not in {r[0] for r in sql(scratch_url, columns)}
        assert sql(scratch_url, "SELECT count(*) FROM notes WHERE id = :id", id=old) == [(1,)]

        command.upgrade(config, "head")

        assert sql(scratch_url, "SELECT withdraw_key_hash FROM notes WHERE id = :id", id=old) == [
            (None,)
        ]
        assert sql(scratch_url, "SELECT version_num FROM alembic_version") == [
            ("0010_note_stamps",)
        ]
    finally:
        get_settings.cache_clear()
