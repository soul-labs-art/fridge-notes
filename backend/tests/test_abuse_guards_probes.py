"""Durable probes from the independent T4/T5 verification of the abuse guards.

They run on real PostgreSQL through the HTTP interface: a burst mixing pins and reports, which
visitor a request is attributed to when no proxy is trusted, and which error wins when a report
names both an unknown fridge and a malformed note id.
"""

import asyncio
from uuid import uuid4

from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.domain.events import NoteHidden
from tests.conftest import BuildClient, EventLog, MakeFridge
from tests.test_abuse_guards_api import PEER, assert_rate_limited, author_hashes, hash_of, pin
from tests.test_notes_api import note_in
from tests.test_reports_api import ip, note_state, pinned_id, report, reports_of


async def test_a_burst_of_pins_and_reports_has_no_5xx_and_hides_each_note_once(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, events: EventLog
) -> None:
    fridge = await make_fridge()
    flagged = [await pinned_id(client, fridge) for _ in range(3)]
    reporters, pins = 6, 12

    responses = await asyncio.gather(
        *(report(client, fridge, note_id, ip(n)) for note_id in flagged for n in range(reporters)),
        *(client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in()) for _ in range(pins)),
    )

    assert [r.status_code for r in responses if r.status_code >= 500] == []
    # A report that arrives after its note was hidden finds nothing to report.
    assert {r.status_code for r in responses} <= {201, 202, 404}
    assert sum(r.status_code == 201 for r in responses) == pins
    for note_id in flagged:
        assert await note_state(engine, note_id) == ("hidden", 3)
        assert len(await reports_of(engine, note_id)) == 3
    await events.settle()
    hidden = [str(e.note_id) for e in events if isinstance(e, NoteHidden)]
    assert sorted(hidden) == sorted(flagged)
    listed = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]
    assert len(listed) == pins


async def test_without_trusted_proxies_x_forwarded_for_never_changes_who_is_who(
    build_client: BuildClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    client = await build_client(peer=PEER, trusted_proxy_hops=0)

    first = await pin(client, fridge, "203.0.113.1")
    spoofed = await pin(client, fridge, "203.0.113.2")
    note_id = str(first.json()["id"])
    reported = await report(client, fridge, note_id, "203.0.113.3")
    again = await report(client, fridge, note_id, "203.0.113.4")

    assert first.status_code == 201
    assert_rate_limited(spoofed, 1, 30)
    assert await author_hashes(engine, fridge) == [hash_of(PEER)]
    assert (reported.status_code, again.status_code) == (202, 202)
    assert await reports_of(engine, note_id) == [hash_of(PEER)]
    assert await note_state(engine, note_id) == ("visible", 1)


async def test_a_malformed_note_id_on_an_unknown_fridge_is_fridge_not_found(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, events: EventLog
) -> None:
    fridge = await make_fridge()
    async with engine.connect() as conn:
        reports_before = (
            await conn.execute(text("SELECT count(*) FROM note_reports"))
        ).scalar_one()

    unknown_fridge_malformed = await report(client, "nope", "not-a-uuid", ip(1))
    unknown_fridge_valid = await report(client, "nope", uuid4(), ip(1))
    known_fridge_malformed = await report(client, fridge, "not-a-uuid", ip(1))

    assert unknown_fridge_malformed.status_code == 404
    assert unknown_fridge_malformed.json() == {"error": {"code": "fridge_not_found"}}
    assert unknown_fridge_valid.status_code == 404
    assert unknown_fridge_valid.json() == {"error": {"code": "fridge_not_found"}}
    assert known_fridge_malformed.status_code == 404
    assert known_fridge_malformed.json() == {"error": {"code": "note_not_found"}}
    async with engine.connect() as conn:
        reports_after = (await conn.execute(text("SELECT count(*) FROM note_reports"))).scalar_one()
    assert reports_after == reports_before
    await events.settle()
    assert not any(isinstance(e, NoteHidden) for e in events)
