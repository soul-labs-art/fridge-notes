import asyncio
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.domain.events import NoteHidden
from tests.conftest import BuildClient, EventLog, FridgeFixture, MakeFridge
from tests.test_abuse_guards_api import assert_rate_limited, hash_of
from tests.test_notes_api import insert_note, note_in

NOT_FOUND = {"error": {"code": "note_not_found"}}


def ip(n: int) -> str:
    return f"203.0.113.{n}"


async def report(
    client: AsyncClient, fridge: FridgeFixture | str, note_id: str | UUID, reporter: str
) -> Response:
    slug = fridge if isinstance(fridge, str) else fridge.slug
    return await client.post(
        f"/api/fridges/{slug}/notes/{note_id}/reports", headers={"X-Forwarded-For": reporter}
    )


async def pinned_id(client: AsyncClient, fridge: FridgeFixture) -> str:
    response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())
    assert response.status_code == 201
    return str(response.json()["id"])


async def seed_report(engine: AsyncEngine, note_id: str, reporter: bytes, age: int) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO note_reports (note_id, reporter_hash, created_at) "
                "VALUES (:note_id, :reporter, :created_at)"
            ),
            {
                "note_id": note_id,
                "reporter": reporter,
                "created_at": datetime.now(UTC) - timedelta(seconds=age),
            },
        )


async def reports_of(engine: AsyncEngine, note_id: str) -> list[bytes]:
    async with engine.connect() as conn:
        result = await conn.execute(
            text("SELECT reporter_hash FROM note_reports WHERE note_id = :id ORDER BY created_at"),
            {"id": note_id},
        )
        return [row.reporter_hash for row in result]


async def note_state(engine: AsyncEngine, note_id: str) -> tuple[str, int]:
    async with engine.connect() as conn:
        row = (
            await conn.execute(
                text("SELECT status, report_count FROM notes WHERE id = :id"), {"id": note_id}
            )
        ).one()
        return str(row.status), int(row.report_count)


async def test_a_report_is_accepted_and_changes_nothing_else(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, events: EventLog
) -> None:
    fridge = await make_fridge()
    note_id = await pinned_id(client, fridge)
    content = (
        "texts, paper, paper_shape, x, y, rotation, drawing, stickers, z, created_at, expires_at"
    )
    async with engine.connect() as conn:
        before = (
            await conn.execute(text(f"SELECT {content} FROM notes WHERE id = '{note_id}'"))
        ).one()
    listed_before = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]

    response = await report(client, fridge, note_id, ip(1))

    assert response.status_code == 202
    assert response.json() == {"hidden": False}
    assert await reports_of(engine, note_id) == [hash_of(ip(1))]
    assert await note_state(engine, note_id) == ("visible", 1)
    async with engine.connect() as conn:
        after = (
            await conn.execute(text(f"SELECT {content} FROM notes WHERE id = '{note_id}'"))
        ).one()
    assert after == before
    assert (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"] == listed_before
    await events.settle()
    assert not any(isinstance(e, NoteHidden) for e in events)


async def test_a_duplicate_report_from_the_same_visitor_does_not_count_twice(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    note_id = await pinned_id(client, fridge)

    first = await report(client, fridge, note_id, ip(1))
    again = await report(client, fridge, note_id, ip(1))

    assert (first.status_code, first.json()) == (202, {"hidden": False})
    assert (again.status_code, again.json()) == (202, {"hidden": False})
    assert await reports_of(engine, note_id) == [hash_of(ip(1))]
    assert await note_state(engine, note_id) == ("visible", 1)


async def test_the_third_distinct_report_hides_the_note_and_publishes_note_hidden(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, events: EventLog
) -> None:
    fridge = await make_fridge()
    note_id = await pinned_id(client, fridge)
    other_id = await pinned_id(client, fridge)

    first = await report(client, fridge, note_id, ip(1))
    second = await report(client, fridge, note_id, ip(2))
    duplicate = await report(client, fridge, note_id, ip(2))
    assert [r.json() for r in (first, second, duplicate)] == [{"hidden": False}] * 3
    await events.settle()
    assert not any(isinstance(e, NoteHidden) for e in events)
    third = await report(client, fridge, note_id, ip(3))

    assert (third.status_code, third.json()) == (202, {"hidden": True})
    assert await note_state(engine, note_id) == ("hidden", 3)
    assert await note_state(engine, other_id) == ("visible", 0)
    listed = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]
    assert [n["id"] for n in listed] == [other_id]
    assert (await client.get(f"/api/fridges/{fridge.slug}")).json()["visible_count"] == 1
    await events.settle()
    hidden = [e for e in events if isinstance(e, NoteHidden)]
    assert [str(e.note_id) for e in hidden] == [note_id]


async def test_the_threshold_comes_from_the_fridge(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE fridges SET report_threshold = 1 WHERE id = :id"), {"id": fridge.id}
        )
    note_id = await pinned_id(client, fridge)

    response = await report(client, fridge, note_id, ip(1))

    assert response.json() == {"hidden": True}
    assert await note_state(engine, note_id) == ("hidden", 1)


async def test_the_default_threshold_is_three(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    async with engine.connect() as conn:
        threshold = (
            await conn.execute(
                text("SELECT report_threshold FROM fridges WHERE id = :id"), {"id": fridge.id}
            )
        ).scalar_one()
        seeded = (
            await conn.execute(text("SELECT report_threshold FROM fridges WHERE slug = 'global'"))
        ).scalar_one()
    assert (threshold, seeded) == (3, 3)


@pytest.mark.parametrize("kind", ["hidden", "fallen", "expired", "unknown", "malformed", "other"])
async def test_reporting_a_note_that_is_not_on_the_fridge_is_404(
    client: AsyncClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    events: EventLog,
    kind: str,
) -> None:
    fridge = await make_fridge()
    other_fridge = await make_fridge()
    now = datetime.now(UTC)
    note_id: str
    match kind:
        case "hidden" | "fallen":
            note_id = await insert_note(engine, fridge, status=kind)
        case "expired":
            note_id = await insert_note(engine, fridge, expires_at=now - timedelta(seconds=1))
        case "unknown":
            note_id = str(uuid4())
        case "malformed":
            note_id = "not-a-uuid"
        case _:
            note_id = await insert_note(engine, other_fridge)

    response = await report(client, fridge, note_id, ip(1))

    assert response.status_code == 404
    assert response.json() == NOT_FOUND
    if kind not in {"malformed", "unknown"}:
        assert await reports_of(engine, note_id) == []
        assert (await note_state(engine, note_id))[1] == 0
    await events.settle()
    assert not any(isinstance(e, NoteHidden) for e in events)


async def test_reporting_on_an_unknown_fridge_is_404(client: AsyncClient) -> None:
    response = await report(client, "nope", uuid4(), ip(1))

    assert response.status_code == 404
    assert response.json() == {"error": {"code": "fridge_not_found"}}


async def test_the_twenty_first_report_within_an_hour_is_429_and_stores_nothing(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    for i in range(19):
        # Seeded reports are 50 s apart; the oldest is 3000 s old.
        note_id = await insert_note(engine, fridge)
        await seed_report(engine, note_id, hash_of(ip(1)), 3000 - 50 * i)
    twentieth = await insert_note(engine, fridge)
    twenty_first = await insert_note(engine, fridge)

    allowed = await report(client, fridge, twentieth, ip(1))
    limited = await report(client, fridge, twenty_first, ip(1))

    assert allowed.status_code == 202
    assert_rate_limited(limited, 590, 600)
    assert await reports_of(engine, twenty_first) == []
    assert await note_state(engine, twenty_first) == ("visible", 0)
    assert (await report(client, fridge, twenty_first, ip(2))).status_code == 202


async def test_a_duplicate_report_is_202_even_when_the_reporter_is_at_the_hourly_limit(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    for i in range(19):
        note_id = await insert_note(engine, fridge)
        await seed_report(engine, note_id, hash_of(ip(1)), 3000 - 50 * i)
    reported = await insert_note(engine, fridge)
    another = await insert_note(engine, fridge)
    assert (await report(client, fridge, reported, ip(1))).status_code == 202  # the 20th

    duplicate = await report(client, fridge, reported, ip(1))
    limited = await report(client, fridge, another, ip(1))

    assert (duplicate.status_code, duplicate.json()) == (202, {"hidden": False})
    assert "retry-after" not in duplicate.headers
    assert await reports_of(engine, reported) == [hash_of(ip(1))]
    assert await note_state(engine, reported) == ("visible", 1)
    assert_rate_limited(limited, 1, 3600)
    assert await reports_of(engine, another) == []


async def test_the_report_limit_comes_from_settings(
    build_client: BuildClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    client = await build_client(trusted_proxy_hops=1, reports_per_hour=1)
    first, second = await insert_note(engine, fridge), await insert_note(engine, fridge)

    allowed = await report(client, fridge, first, ip(1))
    limited = await report(client, fridge, second, ip(1))

    assert allowed.status_code == 202
    assert_rate_limited(limited, 1, 3600)
    assert await reports_of(engine, second) == []


async def test_concurrent_reports_from_distinct_visitors_hide_the_note_exactly_once(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, events: EventLog
) -> None:
    fridge = await make_fridge()
    note_id = await pinned_id(client, fridge)

    responses = await asyncio.gather(*(report(client, fridge, note_id, ip(n)) for n in range(1, 7)))

    accepted = [r for r in responses if r.status_code == 202]
    # The three reports that arrive after the note is hidden find nothing to report.
    assert sorted(r.status_code for r in responses) == [202] * 3 + [404] * 3
    assert sorted(r.json()["hidden"] for r in accepted) == [False, False, True]
    assert {r.text for r in responses if r.status_code == 404} == {
        '{"error":{"code":"note_not_found"}}'
    }
    assert len(await reports_of(engine, note_id)) == 3
    assert await note_state(engine, note_id) == ("hidden", 3)
    await events.settle()
    assert [str(e.note_id) for e in events if isinstance(e, NoteHidden)] == [note_id]


async def test_concurrent_duplicate_reports_count_once(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    note_id = await pinned_id(client, fridge)

    responses = await asyncio.gather(*(report(client, fridge, note_id, ip(1)) for _ in range(5)))

    assert [(r.status_code, r.json()) for r in responses] == [(202, {"hidden": False})] * 5
    assert await reports_of(engine, note_id) == [hash_of(ip(1))]
    assert await note_state(engine, note_id) == ("visible", 1)
