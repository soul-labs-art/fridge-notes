"""Probes from the independent verifier of T2a (S7), adapted to the stamps contract (T3, S2).

They look for what the contract promises about the withdrawal key and about what a withdrawal
leaves behind, from outside: only HTTP and WebSocket, plus a row dump of the three tables that hang
from a note to prove that refusals change nothing.
"""

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.domain.catalog import STAMPS
from tests.conftest import FridgeFixture, MakeFridge, NewFridge, Workers
from tests.test_history_api import as_of, calendar_of, ids
from tests.test_moderation_memories import hide
from tests.test_notes_api import insert_note, note_in
from tests.ws_support import connect
from tests.ws_support import pin as pin_http

STAMP = {"stamp": STAMPS[0], "x": 0.25, "y": 0.5}


def root(fridge: FridgeFixture | str) -> str:
    return f"/api/fridges/{fridge if isinstance(fridge, str) else fridge.slug}"


async def pin(client: AsyncClient, fridge: FridgeFixture) -> dict[str, Any]:
    response = await client.post(f"{root(fridge)}/notes", json=note_in())
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


def key_header(key: str | None) -> dict[str, str]:
    return {} if key is None else {"X-Withdraw-Key": key}


async def dump(engine: AsyncEngine, fridge_id: Any) -> tuple[str, ...]:
    """A digest of every row of the fridge's notes, stamps and reports."""
    queries = (
        "SELECT coalesce(md5(string_agg(to_jsonb(n)::text, '|' ORDER BY n.id)), '') "
        "FROM notes n WHERE fridge_id = :f",
        "SELECT coalesce(md5(string_agg(to_jsonb(s)::text, '|' ORDER BY s.id)), '') "
        "FROM note_stamps s JOIN notes n ON n.id = s.note_id WHERE n.fridge_id = :f",
        "SELECT coalesce(md5(string_agg(to_jsonb(r)::text, '|' ORDER BY r.reporter_hash)), '') "
        "FROM note_reports r JOIN notes n ON n.id = r.note_id WHERE n.fridge_id = :f",
    )
    async with engine.connect() as conn:
        return tuple(
            [(await conn.execute(text(query), {"f": fridge_id})).scalar_one() for query in queries]
        )


async def test_the_answer_that_carries_the_key_is_never_cached(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()

    response = await client.post(f"{root(fridge)}/notes", json=note_in())

    assert response.status_code == 201
    assert "withdraw_key" in response.json()
    assert response.headers["Cache-Control"] == "no-store"


async def test_key_only_in_201_and_not_in_errors_reads_or_logs(
    client: AsyncClient, make_fridge: MakeFridge, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    fridge = await make_fridge()
    note = await pin(client, fridge)
    key = note["withdraw_key"]
    bodies: list[str] = []
    wrong_last = "A" if key[-1] != "A" else "B"
    for wrong in (None, "", "x" * 5000, key[:-1] + wrong_last):
        response = await client.delete(
            f"{root(fridge)}/notes/{note['id']}", headers=key_header(wrong)
        )
        assert response.status_code == 403
        bodies.append(response.text)
    unknown = await client.delete(f"{root(fridge)}/notes/nope", headers=key_header(key))
    bodies.append(unknown.text)
    invalid = await client.post(f"{root(fridge)}/notes", json={**note_in(), "paper": "nope"})
    bodies.append(invalid.text)
    at = datetime.now(UTC).isoformat()
    reads = (
        (root(fridge), {}),
        (f"{root(fridge)}/notes", {}),
        (f"{root(fridge)}/notes", {"at": at}),
        (f"{root(fridge)}/calendar", {"month": at[:7]}),
        (f"{root(fridge)}/share/view", {"note": note["id"]}),
        (f"{root(fridge)}/share/view", {"at": at}),
        (f"{root(fridge)}/share/metadata", {"note": note["id"]}),
        (f"{root(fridge)}/share/metadata", {"at": at}),
        ("/api/catalog", {}),
        (f"{root(fridge)}/visitors", {}),
    )
    for url, params in reads:
        read = await client.get(url, params=params)
        bodies.append(read.text + str(dict(read.headers)))
    for body in bodies:
        assert key not in body and "withdraw" not in body.lower()

    done = await client.delete(f"{root(fridge)}/notes/{note['id']}", headers=key_header(key))

    assert done.status_code == 204 and done.content == b""
    assert key not in caplog.text and "withdraw" not in caplog.text.lower()


async def test_refusals_leave_every_row_identical(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge, other_fridge = await make_fridge(), await make_fridge()
    mine, hidden = await pin(client, fridge), await pin(client, fridge)
    foreign = await pin(client, other_fridge)
    legacy = await insert_note(engine, fridge)
    for n in (1, 2):
        stamped = await client.put(
            f"{root(fridge)}/notes/{mine['id']}/stamp",
            json=STAMP,
            headers={"X-Forwarded-For": f"198.51.100.{n}"},
        )
        assert stamped.status_code == 200
    await client.post(
        f"{root(fridge)}/notes/{mine['id']}/reports", headers={"X-Forwarded-For": "198.51.100.50"}
    )
    await hide(client, fridge, hidden["id"])
    before = (await dump(engine, fridge.id), await dump(engine, other_fridge.id))
    cases: list[tuple[FridgeFixture | str, str, str | None, int]] = [
        (fridge, mine["id"], None, 403),
        (fridge, mine["id"], "", 403),
        (fridge, mine["id"], hidden["withdraw_key"], 403),
        (fridge, mine["id"], foreign["withdraw_key"], 403),
        (fridge, legacy, mine["withdraw_key"], 403),
        (fridge, legacy, None, 403),
        (fridge, hidden["id"], hidden["withdraw_key"], 404),
        (fridge, foreign["id"], foreign["withdraw_key"], 404),
        (other_fridge, mine["id"], mine["withdraw_key"], 404),
        (fridge, str(uuid4()), mine["withdraw_key"], 404),
        ("nonexistent-slug", mine["id"], mine["withdraw_key"], 404),
    ]

    for where, note_id, key, expected in cases:
        response = await client.delete(f"{root(where)}/notes/{note_id}", headers=key_header(key))
        assert response.status_code == expected, (note_id, key, response.status_code, response.text)

    assert before == (await dump(engine, fridge.id), await dump(engine, other_fridge.id))


async def test_concurrent_withdrawals_and_races_with_stamps_and_reports(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    note = await pin(client, fridge)
    url = f"{root(fridge)}/notes"
    results = await asyncio.gather(
        *(
            client.delete(f"{url}/{note['id']}", headers=key_header(note["withdraw_key"]))
            for _ in range(8)
        )
    )
    assert sorted(r.status_code for r in results) == [204] + [404] * 7

    for _ in range(5):
        raced = await pin(client, fridge)
        calls = [client.delete(f"{url}/{raced['id']}", headers=key_header(raced["withdraw_key"]))]
        calls += [client.put(f"{url}/{raced['id']}/stamp", json=STAMP) for _ in range(3)]
        calls += [client.post(f"{url}/{raced['id']}/reports") for _ in range(3)]
        out = await asyncio.gather(*calls)
        assert out[0].status_code == 204
        assert all(r.status_code in {200, 202, 404} for r in out[1:])
        async with engine.connect() as conn:
            for table, column in (
                ("notes", "id"),
                ("note_stamps", "note_id"),
                ("note_reports", "note_id"),
            ):
                found = await conn.execute(
                    text(f"SELECT count(*) FROM {table} WHERE {column} = :i"), {"i": raced["id"]}
                )
                assert found.scalar_one() == 0, table


async def test_every_memory_forgets_a_backdated_withdrawn_note(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    keep, mine = await pin(client, fridge), await pin(client, fridge)
    past = datetime.now(UTC) - timedelta(days=2)
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE notes SET created_at = :p WHERE id IN (:a, :b)"),
            {"p": past, "a": keep["id"], "b": mine["id"]},
        )
    middle = datetime.now(UTC) - timedelta(days=1)
    month, day = f"{past:%Y-%m}", f"{past:%Y-%m-%d}"

    async def counts() -> dict[str, int]:
        days = (await calendar_of(client, fridge, month)).json()["days"]
        return {d["date"]: d["note_count"] for d in days}

    assert ids(await as_of(client, fridge, middle)) == [keep["id"], mine["id"]]
    assert (await counts())[day] == 2

    withdrawn = await client.delete(
        f"{root(fridge)}/notes/{mine['id']}", headers=key_header(mine["withdraw_key"])
    )

    assert withdrawn.status_code == 204
    assert ids(await as_of(client, fridge, middle)) == [keep["id"]]
    assert (await counts())[day] == 1
    for endpoint in ("view", "metadata", "image"):
        gone = await client.get(f"{root(fridge)}/share/{endpoint}", params={"note": mine["id"]})
        assert gone.status_code == 404, endpoint
    for endpoint in ("view", "metadata"):
        shared = await client.get(
            f"{root(fridge)}/share/{endpoint}", params={"at": middle.isoformat()}
        )
        assert mine["id"] not in shared.text
    assert (await client.get(root(fridge))).json()["visible_count"] == 1


def test_ws_pinned_has_no_key_failed_delete_is_silent_and_capacity_frees(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge(capacity=2)
    a, b = workers(), workers()
    url = f"/api/fridges/{fridge.slug}/notes"
    with connect(b, fridge.slug) as socket:
        socket.joined()
        pinned = pin_http(a, fridge.slug)
        key, note_id = pinned.json()["withdraw_key"], pinned.json()["id"]
        message = socket.recv_type("note.pinned")
        assert key not in str(message) and "withdraw" not in str(message).lower()
        wrong = a.delete(f"{url}/{note_id}", headers=key_header("x"))
        assert wrong.status_code == 403
        unknown = a.delete(f"{url}/00000000-0000-4000-8000-000000000000", headers=key_header(key))
        assert unknown.status_code == 404
        assert socket.collect(0.5) == []
        pin_http(a, fridge.slug)
        socket.recv_type("note.pinned")
        assert a.delete(f"{url}/{note_id}", headers=key_header(key)).status_code == 204
        assert socket.recv_type("note.withdrawn")["id"] == note_id
        pin_http(a, fridge.slug)
        assert [m["type"] for m in socket.collect(0.6)] == ["note.pinned"]
