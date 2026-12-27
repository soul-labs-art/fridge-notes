"""T5a (S4): the calendar in the viewer's own time zone (`tz`, an IANA name; absent means UTC).

Notes and visitors are grouped by the day they fall on in that zone. Legacy visitor rows only know
their UTC day (migration 0005 credits them at its last microsecond) and keep that stored date.
"""

from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import FridgeFixture, MakeFridge, NewFridge, Workers
from tests.test_history_api import invalid, stored
from tests.test_notes_api import insert_note
from tests.test_visitors import FakeClock, seed_total, visit

BOGOTA, TOKYO, MADRID = "America/Bogota", "Asia/Tokyo", "Europe/Madrid"
KIRITIMATI, PAGO_PAGO = "Pacific/Kiritimati", "Pacific/Pago_Pago"  # UTC+14 and UTC-11
IP_1, IP_2, IP_3, IP_4 = "203.0.113.1", "203.0.113.2", "203.0.113.3", "203.0.113.4"


def utc(
    year: int,
    month: int,
    day: int,
    hour: int = 0,
    minute: int = 0,
    second: int = 0,
    microsecond: int = 0,
) -> datetime:
    return datetime(year, month, day, hour, minute, second, microsecond, UTC)


async def calendar_in(
    client: AsyncClient, fridge: FridgeFixture | str, month: str, tz: str | None
) -> Response:
    slug = fridge if isinstance(fridge, str) else fridge.slug
    params = {"month": month} | ({} if tz is None else {"tz": tz})
    return await client.get(f"/api/fridges/{slug}/calendar", params=params)


def by_day(response: Response, field: str) -> dict[str, int]:
    assert response.status_code == 200, response.text
    return {day["date"]: day[field] for day in response.json()["days"] if day[field]}


async def pin_at(engine: AsyncEngine, fridge: FridgeFixture, at: datetime, **kwargs: Any) -> None:
    await insert_note(engine, fridge, created_at=at, expires_at=at + timedelta(days=7), **kwargs)


# --- notes ------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("tz", "day"),
    [
        (None, "2026-12-10"),  # before `tz` existed: UTC
        ("UTC", "2026-12-10"),
        (TOKYO, "2026-12-10"),  # 11:00 at UTC+9
        (BOGOTA, "2026-12-09"),  # 21:00 at UTC-5
    ],
)
async def test_a_note_counts_on_the_day_it_was_pinned_in_the_viewers_zone(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, tz: str | None, day: str
) -> None:
    fridge = await make_fridge()
    await pin_at(engine, fridge, utc(2026, 12, 10, 2))
    await pin_at(engine, fridge, utc(2026, 12, 10, 2), status="hidden")  # in no view
    other = await make_fridge()
    await pin_at(engine, other, utc(2026, 12, 10, 2))

    response = await calendar_in(client, fridge, "2026-12", tz)

    assert by_day(response, "note_count") == {day: 1}
    assert all(set(d) == {"date", "note_count", "visitors"} for d in response.json()["days"])


@pytest.mark.parametrize(
    ("month", "tz", "pinned", "expected"),
    [
        # 22:00 on 30 November at UTC-5: November in Bogotá, December in UTC.
        ("2026-11", BOGOTA, utc(2026, 12, 1, 3), {"2026-11-30": 1}),
        ("2026-12", BOGOTA, utc(2026, 12, 1, 3), {}),
        ("2026-12", None, utc(2026, 12, 1, 3), {"2026-12-01": 1}),
        # 01:00 on 1 December at UTC+9: December in Tokyo, November in UTC.
        ("2026-12", TOKYO, utc(2026, 11, 30, 16), {"2026-12-01": 1}),
        ("2026-11", TOKYO, utc(2026, 11, 30, 16), {}),
        ("2026-11", None, utc(2026, 11, 30, 16), {"2026-11-30": 1}),
        # 23:59:59 on 30 November at UTC+9: still November.
        ("2026-11", TOKYO, utc(2026, 11, 30, 14, 59, 59), {"2026-11-30": 1}),
    ],
)
async def test_a_note_near_midnight_belongs_to_the_month_of_the_viewers_zone(
    client: AsyncClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    month: str,
    tz: str | None,
    pinned: datetime,
    expected: dict[str, int],
) -> None:
    fridge = await make_fridge()
    await pin_at(engine, fridge, pinned)

    response = await calendar_in(client, fridge, month, tz)

    assert by_day(response, "note_count") == expected


async def test_days_follow_the_daylight_saving_change_of_the_zone(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    # Madrid skipped 02:00-03:00 on 29 March 2026 (01:00 UTC): that day lasted 23 hours, from
    # 23:00 UTC on the 28th to 22:00 UTC on the 29th; before it Madrid was UTC+1, after, UTC+2.
    fridge = await make_fridge()
    for at in (
        utc(2026, 3, 28, 22, 59, 59),
        utc(2026, 3, 28, 23),
        utc(2026, 3, 29, 21, 59, 59),
        utc(2026, 3, 29, 22),
        utc(2026, 3, 31, 21, 59, 59),  # 23:59:59 on the 31st at UTC+2
        utc(2026, 3, 31, 22),  # April in Madrid
    ):
        await pin_at(engine, fridge, at)

    march = await calendar_in(client, fridge, "2026-03", MADRID)
    april = await calendar_in(client, fridge, "2026-04", MADRID)

    assert by_day(march, "note_count") == {
        "2026-03-28": 1,
        "2026-03-29": 2,
        "2026-03-30": 1,
        "2026-03-31": 1,
    }
    assert by_day(april, "note_count") == {"2026-04-01": 1}


async def test_the_last_day_is_the_local_today_and_a_month_not_begun_there_is_in_the_future(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    for tz in (KIRITIMATI, PAGO_PAGO):
        zone = ZoneInfo(tz)
        before = datetime.now(zone).date()
        response = await calendar_in(client, fridge, f"{before:%Y-%m}", tz)
        after = datetime.now(zone).date()

        assert response.status_code == 200
        days = [day["date"] for day in response.json()["days"]]
        assert days[0] == before.replace(day=1).isoformat()
        assert days[-1] in (before.isoformat(), after.isoformat())

    next_month = datetime.now(ZoneInfo(KIRITIMATI)).date().replace(day=1) + timedelta(days=32)
    future = await calendar_in(client, fridge, f"{next_month:%Y-%m}", KIRITIMATI)
    assert (future.status_code, future.json()) == (422, invalid("month"))


@pytest.mark.parametrize(
    "tz",
    [
        "",
        "Mars/Olympus",
        "Bogota",
        "america/bogota",  # names are case-sensitive
        " America/Bogota",
        "America",  # a region, not a zone
        "UTC+5",
        "../etc/passwd",
        "/etc/localtime",
        "America/Bogota\x00",
        "zone.tab",
    ],
)
async def test_an_invalid_zone_is_422_on_tz_and_changes_nothing(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, tz: str
) -> None:
    fridge = await make_fridge()
    await pin_at(engine, fridge, utc(2026, 12, 10, 2))
    before = await stored(engine, fridge)

    response = await calendar_in(client, fridge, "2026-12", tz)

    assert (response.status_code, response.json()) == (422, invalid("tz"))
    assert await stored(engine, fridge) == before
    assert by_day(await calendar_in(client, fridge, "2026-12", BOGOTA), "note_count") == {
        "2026-12-09": 1
    }


# --- visitors ---------------------------------------------------------------------------------


def test_visitors_are_counted_on_the_local_day_of_each_visit(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    clock = FakeClock(utc(2026, 12, 10, 2))
    app = workers(clock=clock)
    for at, ip in (
        (utc(2026, 12, 10, 2), IP_1),  # 21:00 on the 9th at Bogotá, 11:00 at Tokyo
        (utc(2026, 12, 10, 6), IP_2),  # 01:00 on the 10th at Bogotá, 15:00 at Tokyo
        (utc(2026, 12, 10, 12), IP_3),  # 07:00 at Bogotá, 21:00 at Tokyo
        (utc(2026, 12, 10, 15, 30), IP_4),  # 10:30 at Bogotá, 00:30 on the 11th at Tokyo
    ):
        clock.now = at
        visit(app, fridge.slug, ip)

    def visitors(tz: str | None) -> dict[str, int]:
        params = {"month": "2026-12"} | ({} if tz is None else {"tz": tz})
        response = app.get(f"/api/fridges/{fridge.slug}/calendar", params=params)
        assert response.status_code == 200, response.text
        return by_day(response, "visitors")

    assert visitors(None) == {"2026-12-10": 4}
    assert visitors("UTC") == {"2026-12-10": 4}
    assert visitors(BOGOTA) == {"2026-12-09": 1, "2026-12-10": 3}
    assert visitors(TOKYO) == {"2026-12-10": 3, "2026-12-11": 1}


async def test_legacy_visitors_keep_the_day_they_were_stored_on(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    await seed_total(engine, fridge, date(2026, 12, 10), 3)
    # What migration 0005 wrote for a day known only as a total: the last microsecond of that day.
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO fridge_visit_times VALUES (:id, :at, 3)"),
            {"id": fridge.id, "at": utc(2026, 12, 10, 23, 59, 59, 999999)},
        )

    for tz in (None, "UTC", TOKYO, BOGOTA, PAGO_PAGO):
        response = await calendar_in(client, fridge, "2026-12", tz)

        assert by_day(response, "visitors") == {"2026-12-10": 3}, tz
    november = await calendar_in(client, fridge, "2026-11", TOKYO)
    assert by_day(november, "visitors") == {}
