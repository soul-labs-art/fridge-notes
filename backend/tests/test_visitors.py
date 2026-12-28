"""T11 (S18, L22): unique visitors per UTC day, live over WebSocket, kept as daily totals.

A visit is a WebSocket connect. The visitor is the existing HMAC client hash, stored per fridge and
UTC day only until the retention scrub; the per-day total is kept forever.
"""

import asyncio
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from starlette.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.application.scrub_retention import ScrubRetention
from app.domain.entities import ScrubCounts
from app.infrastructure.retention_store import PgRetentionStore
from tests.conftest import BuildClient, FridgeFixture, MakeFridge, NewFridge, Workers
from tests.test_abuse_guards_api import hash_of
from tests.test_history_api import month_before_last
from tests.ws_support import connect

PERIOD = timedelta(days=30)
IP_1, IP_2, IP_3 = "203.0.113.1", "203.0.113.2", "203.0.113.3"


def today() -> date:
    return datetime.now(UTC).date()


def from_ip(ip: str) -> dict[str, str]:
    return {"x-forwarded-for": ip}


class FakeClock:
    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


def visit(client: TestClient, slug: str, ip: str) -> dict[str, Any]:
    """Connect as `ip`, read the greeting and leave; the visit is counted before the greeting."""
    with connect(client, slug, **from_ip(ip)) as socket:
        socket.joined()
        greeting: dict[str, Any] = socket.recv_type("visitors")
        return greeting


def total(client: TestClient, slug: str, day: date | None = None) -> int:
    params = {} if day is None else {"date": day.isoformat()}
    response = client.get(f"/api/fridges/{slug}/visitors", params=params)
    assert response.status_code == 200, response.text
    assert response.json()["date"] == (day or today()).isoformat()
    return int(response.json()["count"])


def stored(database_url: str, sql: str, **params: Any) -> list[Any]:
    async def query() -> list[Any]:
        engine = create_async_engine(database_url, poolclass=NullPool)
        try:
            async with engine.connect() as conn:
                return [tuple(row) for row in await conn.execute(text(sql), params)]
        finally:
            await engine.dispose()

    return asyncio.run(query())


# --- counting a visit -------------------------------------------------------------------------


def test_the_same_visitor_connecting_many_times_counts_once_a_day(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()

    greetings = [visit((a, b)[n % 2], fridge.slug, IP_1) for n in range(6)]

    assert [g["count"] for g in greetings] == [1] * 6
    assert total(a, fridge.slug) == total(b, fridge.slug) == 1


def test_two_browsers_on_one_network_count_once_each(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    client = workers()
    first = "9de5d886-8017-472a-b9b6-012eb8483c30"
    second = "48cb20b6-b6e3-47d0-beb3-11258d6412b3"
    for browser, ip, expected in ((first, IP_1, 1), (second, IP_1, 2), (first, IP_2, 2)):
        with connect(client, f"{fridge.slug}?visitor={browser}", **from_ip(ip)) as socket:
            socket.joined()
            assert socket.recv_type("visitors")["count"] == expected
    assert total(client, fridge.slug) == 2


def test_another_visitor_counts_again_and_each_greeting_shows_the_total_so_far(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()

    first = visit(a, fridge.slug, IP_1)
    second = visit(b, fridge.slug, IP_2)
    again = visit(a, fridge.slug, IP_1)
    third = visit(b, fridge.slug, IP_3)

    assert [m["count"] for m in (first, second, again, third)] == [1, 2, 2, 3]
    assert {m["date"] for m in (first, second, again, third)} == {today().isoformat()}
    assert total(a, fridge.slug) == 3


def test_concurrent_connects_across_two_instances_count_each_visitor_once(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    visitors = [IP_1] * 12 + [IP_2] * 12 + [f"198.51.100.{n}" for n in range(1, 7)]

    def arrive(n: int, ip: str) -> tuple[Any, dict[str, Any]]:
        # Connect concurrently; the sockets are left open and closed one by one below, because the
        # test client cannot close several sessions from several threads at once.
        session = connect((a, b)[n % 2], fridge.slug, **from_ip(ip))
        socket = session.__enter__()
        socket.joined()
        return session, socket.recv_type("visitors")

    with ThreadPoolExecutor(max_workers=10) as pool:
        futures = [pool.submit(arrive, n, ip) for n, ip in enumerate(visitors)]
        arrivals = [future.result() for future in futures]
    for session, _ in arrivals:
        session.__exit__(None, None, None)
    results = [greeting for _, greeting in arrivals]

    assert total(a, fridge.slug) == total(b, fridge.slug) == 8
    assert max(m["count"] for m in results) == 8


def test_the_lifetime_count_continues_across_utc_midnight(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    day = today() - timedelta(days=3)
    clock = FakeClock(datetime(day.year, day.month, day.day, 23, 59, 59, 999999, tzinfo=UTC))
    a, b = workers(clock=clock), workers(clock=clock)
    assert visit(a, fridge.slug, IP_1)["count"] == 1
    assert visit(b, fridge.slug, IP_1)["count"] == 1
    assert visit(a, fridge.slug, IP_2)["count"] == 2

    clock.now = clock.now + timedelta(microseconds=1)  # 00:00:00 of the next day

    assert total(a, fridge.slug, day + timedelta(days=1)) == 0
    assert total(a, fridge.slug) == 2
    greeting = visit(b, fridge.slug, IP_1)  # the same visitor counts again on a new day
    assert greeting == {
        "type": "visitors",
        "date": (day + timedelta(days=1)).isoformat(),
        "count": 3,
    }
    assert total(a, fridge.slug, day + timedelta(days=1)) == 1
    assert total(a, fridge.slug, day) == 2
    assert total(a, fridge.slug) == 3


def test_history_counts_visits_through_the_exact_instant(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    at = datetime.now(UTC).replace(hour=13, microsecond=123456) - timedelta(days=2)
    clock = FakeClock(at - timedelta(days=1))
    a = workers(clock=clock)
    assert visit(a, fridge.slug, IP_1)["count"] == 1
    clock.now = at
    assert visit(a, fridge.slug, IP_1)["count"] == 2
    assert visit(a, fridge.slug, IP_2)["count"] == 3
    clock.now += timedelta(microseconds=1)
    assert visit(a, fridge.slug, IP_3)["count"] == 4

    for instant, expected in (
        (at - timedelta(days=2), 0),
        (at - timedelta(microseconds=1), 1),
        (at, 3),
        (clock.now, 4),
    ):
        response = a.get(f"/api/fridges/{fridge.slug}/visitors", params={"at": instant.isoformat()})
        assert response.status_code == 200
        assert response.json() == {"date": instant.date().isoformat(), "count": expected}


def test_the_visitor_counts_read_days_and_instants_in_the_viewers_zone(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    clock = FakeClock(datetime(2026, 12, 10, 2, tzinfo=UTC))
    a = workers(clock=clock)
    visit(a, fridge.slug, IP_1)  # 21:00 on the 9th at Bogotá
    clock.now = datetime(2026, 12, 10, 6, tzinfo=UTC)
    visit(a, fridge.slug, IP_2)  # 01:00 on the 10th at Bogotá

    def read(**params: str) -> tuple[int, dict[str, Any]]:
        response = a.get(f"/api/fridges/{fridge.slug}/visitors", params=params)
        return response.status_code, response.json()

    bogota = {"tz": "America/Bogota"}
    assert read(date="2026-12-09", **bogota) == (200, {"date": "2026-12-09", "count": 1})
    assert read(date="2026-12-10", **bogota) == (200, {"date": "2026-12-10", "count": 1})
    assert read(date="2026-12-10") == (200, {"date": "2026-12-10", "count": 2})  # UTC
    # An instant is absolute: the same total, named by the local date of that instant.
    at = "2026-12-10T03:00:00Z"
    assert read(at=at, **bogota) == (200, {"date": "2026-12-09", "count": 1})
    assert read(at=at) == (200, {"date": "2026-12-10", "count": 1})
    assert read(**bogota)[1]["count"] == 2  # the lifetime total, whatever the zone


async def test_the_visitor_day_and_the_future_are_those_of_the_viewers_zone(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    zone = ZoneInfo("Pacific/Kiritimati")  # UTC+14: its today can be tomorrow in UTC
    local_today = datetime.now(zone).date()
    params = {"tz": "Pacific/Kiritimati"}

    now = await visitors_of(client, fridge.slug, **params)
    today_there = await visitors_of(client, fridge.slug, date=local_today.isoformat(), **params)
    tomorrow_there = await visitors_of(
        client, fridge.slug, date=(local_today + timedelta(days=1)).isoformat(), **params
    )

    assert now.status_code == 200
    assert now.json()["date"] in (local_today.isoformat(), datetime.now(zone).date().isoformat())
    assert (today_there.status_code, today_there.json()) == (
        200,
        {"date": local_today.isoformat(), "count": 0},
    )
    assert (tomorrow_there.status_code, tomorrow_there.json()) == (
        422,
        {"error": {"code": "invalid_note", "field": "date"}},
    )


async def test_an_invalid_zone_on_the_visitors_is_422_on_tz(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    await seed_total(engine, fridge, today(), 4)

    response = await visitors_of(client, fridge.slug, tz="Mars/Olympus")

    assert (response.status_code, response.json()) == (
        422,
        {"error": {"code": "invalid_note", "field": "tz"}},
    )
    assert (await visitors_of(client, fridge.slug)).json()["count"] == 4


def test_only_the_client_hash_is_stored_never_the_ip(
    workers: Workers, new_fridge: NewFridge, database_url: str
) -> None:
    fridge = new_fridge()
    a = workers()
    visit(a, fridge.slug, IP_1)

    rows = stored(
        database_url,
        "SELECT day, visitor_hash FROM fridge_visits WHERE fridge_id = :id",
        id=fridge.id,
    )

    assert rows == [(today(), hash_of(IP_1))]
    assert IP_1.encode() not in rows[0][1]


def test_a_refused_or_unknown_connection_counts_no_visit(
    workers: Workers, new_fridge: NewFridge, database_url: str
) -> None:
    fridge = new_fridge()
    a = workers()

    with pytest.raises(WebSocketDisconnect), connect(a, fridge.slug, origin="http://evil.example"):
        pass
    with pytest.raises(WebSocketDisconnect) as closed, connect(a, "no-such-fridge") as socket:
        socket.recv()

    assert closed.value.code == 4404
    assert total(a, fridge.slug) == 0
    assert stored(
        database_url, "SELECT count(*) FROM fridge_visits WHERE fridge_id = :id", id=fridge.id
    ) == [(0,)]


# --- live -------------------------------------------------------------------------------------


def test_the_count_is_greeted_right_after_presence_and_pushed_live_only_when_it_changes(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    now = today().isoformat()
    with connect(a, fridge.slug, **from_ip(IP_1)) as x:
        assert x.recv()["type"] == "presence"
        assert x.recv() == {"type": "visitors", "date": now, "count": 1}

        with connect(b, fridge.slug, **from_ip(IP_2)) as y:
            assert y.recv_type("visitors") == {"type": "visitors", "date": now, "count": 2}
            assert x.recv_type("visitors") == {"type": "visitors", "date": now, "count": 2}

            with connect(a, fridge.slug, **from_ip(IP_1)) as z:  # a visitor already counted
                assert z.recv_type("visitors") == {"type": "visitors", "date": now, "count": 2}
                for socket in (x, y, z):
                    assert socket.collect(0.5, ignore=("presence",)) == []

            with connect(b, fridge.slug, **from_ip(IP_3)) as w:
                assert w.recv_type("visitors") == {"type": "visitors", "date": now, "count": 3}
                for socket in (x, y):
                    assert socket.recv_type("visitors") == {
                        "type": "visitors",
                        "date": now,
                        "count": 3,
                    }


def test_a_visit_is_announced_only_to_the_sockets_of_its_fridge(
    workers: Workers, new_fridge: NewFridge
) -> None:
    kitchen, garage = new_fridge(), new_fridge()
    a = workers()
    with connect(a, kitchen.slug, **from_ip(IP_1)) as in_kitchen:
        in_kitchen.joined()
        in_kitchen.recv_type("visitors")

        visit(a, garage.slug, IP_2)

        assert in_kitchen.collect(0.5, ignore=("presence",)) == []
        assert total(a, kitchen.slug) == 1
        assert total(a, garage.slug) == 1


# --- HTTP and the calendar --------------------------------------------------------------------


async def seed_total(engine: AsyncEngine, fridge: FridgeFixture, day: date, count: int) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO fridge_visitor_totals (fridge_id, day, count) "
                "VALUES (:id, :day, :count)"
            ),
            {"id": fridge.id, "day": day, "count": count},
        )
        await conn.execute(
            text(
                "INSERT INTO fridge_visit_lifetime_totals (fridge_id, count) VALUES (:id, :count) "
                "ON CONFLICT (fridge_id) DO UPDATE "
                "SET count = fridge_visit_lifetime_totals.count + EXCLUDED.count"
            ),
            {"id": fridge.id, "count": count},
        )


async def seed_visit(engine: AsyncEngine, fridge: FridgeFixture, day: date, ip: str) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO fridge_visits (fridge_id, day, visitor_hash) VALUES (:id, :day, :hash)"
            ),
            {"id": fridge.id, "day": day, "hash": hash_of(ip)},
        )


async def visitors_of(client: AsyncClient, slug: str, **params: str) -> Response:
    return await client.get(f"/api/fridges/{slug}/visitors", params=params)


async def test_the_visitors_endpoint_defaults_to_lifetime_and_can_read_one_day(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    other = await make_fridge()
    await seed_total(engine, fridge, today(), 4)
    await seed_total(engine, fridge, today() - timedelta(days=9), 7)
    await seed_total(engine, other, today(), 99)

    default = await visitors_of(client, fridge.slug)
    past = await visitors_of(client, fridge.slug, date=(today() - timedelta(days=9)).isoformat())
    quiet = await visitors_of(client, fridge.slug, date="2020-02-29")

    assert (default.status_code, default.json()) == (
        200,
        {"date": today().isoformat(), "count": 11},
    )
    assert past.json() == {"date": (today() - timedelta(days=9)).isoformat(), "count": 7}
    assert quiet.json() == {"date": "2020-02-29", "count": 0}


@pytest.mark.parametrize("at", ["", "2026-01-01T00:00:00", "9999-12-31T00:00:00Z"])
async def test_visitor_history_rejects_invalid_or_future_instants(
    client: AsyncClient, make_fridge: MakeFridge, at: str
) -> None:
    fridge = await make_fridge()
    response = await visitors_of(client, fridge.slug, at=at)
    assert (response.status_code, response.json()) == (
        422,
        {"error": {"code": "invalid_note", "field": "at"}},
    )


INVALID_DATES = {
    "month 13": "2026-13-01",
    "no 30th of february": "2026-02-30",
    "compact": "20260101",
    "short": "2026-1-1",
    "empty": "",
    "garbage": "yesterday",
    "an instant": "2026-01-01T00:00:00Z",
    "year zero": "0000-01-01",
    "far future": "9999-12-31",
}


@pytest.mark.parametrize("day", list(INVALID_DATES.values()), ids=list(INVALID_DATES))
async def test_an_invalid_or_future_date_is_422_and_changes_nothing(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, day: str
) -> None:
    fridge = await make_fridge()
    await seed_total(engine, fridge, today(), 4)

    response = await visitors_of(client, fridge.slug, date=day)

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "invalid_note", "field": "date"}}
    assert (await visitors_of(client, fridge.slug)).json()["count"] == 4


async def test_tomorrow_is_in_the_future_and_the_fridge_must_exist(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()

    tomorrow = await visitors_of(
        client, fridge.slug, date=(today() + timedelta(days=1)).isoformat()
    )
    unknown = await visitors_of(client, "nope")

    assert (tomorrow.status_code, tomorrow.json()) == (
        422,
        {"error": {"code": "invalid_note", "field": "date"}},
    )
    assert (unknown.status_code, unknown.json()) == (404, {"error": {"code": "fridge_not_found"}})


async def test_the_calendar_shows_each_days_total_of_visitors(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    other = await make_fridge()
    key, first, length = month_before_last()
    await seed_total(engine, fridge, first, 5)
    await seed_total(engine, fridge, first + timedelta(days=length - 1), 7)
    await seed_total(engine, other, first, 99)

    response = await client.get(f"/api/fridges/{fridge.slug}/calendar", params={"month": key})

    assert response.status_code == 200
    days = {day["date"]: day for day in response.json()["days"]}
    assert days[first.isoformat()]["visitors"] == 5
    assert days[(first + timedelta(days=length - 1)).isoformat()]["visitors"] == 7
    assert sum(day["visitors"] for day in days.values()) == 12
    assert all(day["note_count"] == 0 for day in days.values())


async def test_the_calendar_of_the_current_month_includes_todays_visitors(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    await seed_total(engine, fridge, today(), 3)

    response = await client.get(
        f"/api/fridges/{fridge.slug}/calendar", params={"month": f"{today():%Y-%m}"}
    )

    assert response.json()["days"][-1] == {
        "date": today().isoformat(),
        "note_count": 0,
        "visitors": 3,
    }


# --- retention --------------------------------------------------------------------------------


async def test_the_scrub_deletes_old_visitor_hashes_and_keeps_the_totals(
    build_client: BuildClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    caplog: pytest.LogCaptureFixture,
) -> None:
    fridge = await make_fridge()
    old, edge, recent = today() - timedelta(days=45), today() - PERIOD, today() - timedelta(days=5)
    older = today() - PERIOD - timedelta(days=1)
    for day, ips in ((old, [IP_1, IP_2]), (older, [IP_1]), (edge, [IP_1]), (recent, [IP_1])):
        for ip in ips:
            await seed_visit(engine, fridge, day, ip)
        await seed_total(engine, fridge, day, len(ips))
    scrub = ScrubRetention(PgRetentionStore(async_sessionmaker(engine)), PERIOD)
    caplog.set_level(logging.INFO)

    counts = await scrub.execute()

    assert counts == ScrubCounts(authors_cleared=0, reports_deleted=0, visits_deleted=3)
    assert "retention scrub: 3 visitor hashes deleted" in caplog.messages
    async with engine.connect() as conn:
        left = (
            (
                await conn.execute(
                    text("SELECT day FROM fridge_visits WHERE fridge_id = :id ORDER BY day"),
                    {"id": fridge.id},
                )
            )
            .scalars()
            .all()
        )
    assert left == [edge, recent]  # a day is kept until it is wholly older than the period
    # An app is started only now: its own scrub at startup must not race the counts above.
    client = await build_client()
    for day, expected in ((old, 2), (older, 1), (edge, 1), (recent, 1)):
        response = await visitors_of(client, fridge.slug, date=day.isoformat())
        assert response.json()["count"] == expected
    assert await scrub.execute() == ScrubCounts(0, 0, visits_deleted=0)
