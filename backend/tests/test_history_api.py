"""T10 (S17): the fridge as it was at any instant (`?at=`) and the calendar of pinned days."""

import calendar
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import EventLog, FridgeFixture, MakeFridge
from tests.test_notes_api import NOTE_KEYS, insert_note, note_in
from tests.test_reports_api import report

EPS = timedelta(microseconds=1)
WEEK = timedelta(days=7)


def invalid(field: str) -> dict[str, Any]:
    return {"error": {"code": "invalid_note", "field": field}}


async def as_of(client: AsyncClient, fridge: FridgeFixture | str, at: datetime | str) -> Response:
    slug = fridge if isinstance(fridge, str) else fridge.slug
    value = at if isinstance(at, str) else at.isoformat()
    return await client.get(f"/api/fridges/{slug}/notes", params={"at": value})


def ids(response: Response) -> list[str]:
    assert response.status_code == 200, response.text
    return [note["id"] for note in response.json()["notes"]]


async def calendar_of(client: AsyncClient, fridge: FridgeFixture | str, month: str) -> Response:
    slug = fridge if isinstance(fridge, str) else fridge.slug
    return await client.get(f"/api/fridges/{slug}/calendar", params={"month": month})


async def stored(engine: AsyncEngine, fridge: FridgeFixture) -> list[Any]:
    async with engine.connect() as conn:
        result = await conn.execute(
            text("SELECT * FROM notes WHERE fridge_id = :id ORDER BY z"), {"id": fridge.id}
        )
        return [tuple(row) for row in result]


async def pin(client: AsyncClient, fridge: FridgeFixture) -> dict[str, Any]:
    response = await client.post(f"/api/fridges/{fridge.slug}/notes", json=note_in())
    assert response.status_code == 201
    body: dict[str, Any] = response.json()
    return body


# --- the as-of view ---------------------------------------------------------------------------


async def test_the_as_of_view_follows_pinning_falling_and_expiry_and_never_shows_hidden(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    t1 = datetime.now(UTC).replace(microsecond=0) - timedelta(days=10)
    t2, t3 = t1 + timedelta(hours=1), t1 + timedelta(hours=2)
    fallen = await insert_note(
        engine, fridge, status="fallen", created_at=t1, expires_at=t1 + WEEK, fell_at=t2
    )
    expiring = await insert_note(engine, fridge, created_at=t1, expires_at=t3)
    hidden = await insert_note(engine, fridge, status="hidden", created_at=t1, expires_at=t1 + WEEK)
    late = await insert_note(engine, fridge, created_at=t2, expires_at=t2 + WEEK)
    assert hidden not in (fallen, expiring, late)

    views = {
        "before the first note": (t1 - EPS, []),
        "when it is pinned": (t1, [fallen, expiring]),
        "between": (t1 + timedelta(minutes=30), [fallen, expiring]),
        "just before the fall": (t2 - EPS, [fallen, expiring]),
        "when the first falls and another is pinned": (t2, [expiring, late]),
        "just before the expiry": (t3 - EPS, [expiring, late]),
        "when the second expires": (t3, [late]),
        "after": (t3 + timedelta(hours=1), [late]),
        "when the last expires": (t2 + WEEK, []),
        "now": (datetime.now(UTC), []),
    }
    for name, (at, expected) in views.items():
        assert ids(await as_of(client, fridge, at)) == expected, name


async def test_the_as_of_view_orders_by_z_not_by_age(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    t1 = datetime.now(UTC) - timedelta(days=3)
    newer_first = await insert_note(engine, fridge, created_at=t1 + timedelta(hours=1))
    older_last = await insert_note(engine, fridge, created_at=t1)

    response = await as_of(client, fridge, t1 + timedelta(hours=2))

    assert ids(response) == [newer_first, older_last]
    assert [n["z"] for n in response.json()["notes"]] == sorted(
        n["z"] for n in response.json()["notes"]
    )


async def test_the_as_of_view_has_the_note_shape_of_the_current_view(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    for _ in range(3):
        await pin(client, fridge)
    current = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()

    response = await as_of(client, fridge, datetime.now(UTC))

    assert response.status_code == 200
    assert set(response.json()) == {"at", "notes"}
    assert response.json()["notes"] == current["notes"]
    assert len(current["notes"]) == 3
    assert all(set(note) == NOTE_KEYS for note in response.json()["notes"])


async def test_the_effective_instant_is_echoed_in_utc_whatever_the_spelling(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    instant = datetime.now(UTC).replace(microsecond=123456) - timedelta(days=2)
    pinned = await insert_note(engine, fridge, created_at=instant, expires_at=instant + WEEK)
    spellings = [
        f"{instant:%Y-%m-%dT%H:%M:%S.%f}Z",
        instant.isoformat(),
        instant.astimezone(timezone(timedelta(hours=2))).isoformat(),
        instant.astimezone(timezone(timedelta(hours=-5, minutes=-30))).isoformat(),
    ]

    for spelling in spellings:
        response = await as_of(client, fridge, spelling)

        assert ids(response) == [pinned], spelling
        echoed = datetime.fromisoformat(response.json()["at"])
        assert echoed == instant, spelling
        assert echoed.utcoffset() == timedelta(0), spelling
    assert ids(await as_of(client, fridge, instant - EPS)) == []


async def test_an_instant_before_the_fridge_existed_is_an_empty_view(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    await pin(client, fridge)

    for at in (datetime.now(UTC) - timedelta(days=400), "0001-01-01T00:00:00Z"):
        response = await as_of(client, fridge, at)

        assert response.status_code == 200
        assert response.json()["notes"] == []
    assert datetime.fromisoformat(response.json()["at"]) == datetime(1, 1, 1, tzinfo=UTC)


async def test_a_real_capacity_fall_leaves_the_past_view_exactly_at_fell_at(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge(capacity=1)
    first = await pin(client, fridge)
    second = await pin(client, fridge)
    async with engine.connect() as conn:
        fell_at = (
            await conn.execute(
                text("SELECT fell_at FROM notes WHERE id = :id"), {"id": first["id"]}
            )
        ).scalar_one()

    assert ids(await as_of(client, fridge, first["created_at"])) == [first["id"]]
    assert ids(await as_of(client, fridge, fell_at - EPS)) == [first["id"]]
    assert ids(await as_of(client, fridge, fell_at)) == [second["id"]]
    assert ids(await as_of(client, fridge, datetime.now(UTC))) == [second["id"]]


async def test_a_note_hidden_by_reports_leaves_every_view_retroactively(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    kept, flagged = await pin(client, fridge), await pin(client, fridge)
    seen_at = datetime.now(UTC)
    assert ids(await as_of(client, fridge, seen_at)) == [kept["id"], flagged["id"]]

    for n in range(1, 4):
        assert (await report(client, fridge, flagged["id"], f"203.0.113.{n}")).status_code == 202

    assert ids(await as_of(client, fridge, seen_at)) == [kept["id"]]
    assert ids(await as_of(client, fridge, datetime.now(UTC))) == [kept["id"]]
    current = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]
    assert [n["id"] for n in current] == [kept["id"]]


async def test_an_unknown_fridge_has_no_past_either(client: AsyncClient) -> None:
    response = await as_of(client, "nope", datetime.now(UTC) - timedelta(days=1))

    assert response.status_code == 404
    assert response.json() == {"error": {"code": "fridge_not_found"}}


INVALID_AT = {
    "no timezone": "2026-01-01T00:00:00",
    "date only": "2026-01-01",
    "garbage": "yesterday",
    "empty": "",
    "impossible date": "2026-13-45T00:00:00Z",
    "unix time": "1767225600",
    "unrepresentable in UTC": "0001-01-01T00:00:00+05:00",
    "far future": "9999-12-31T23:59:59Z",
}


@pytest.mark.parametrize("at", list(INVALID_AT.values()), ids=list(INVALID_AT))
async def test_an_invalid_at_is_422_and_changes_nothing(
    client: AsyncClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    events: EventLog,
    at: str,
) -> None:
    fridge = await make_fridge()
    await pin(client, fridge)
    before = await stored(engine, fridge)

    response = await as_of(client, fridge, at)

    assert response.status_code == 422
    assert response.json() == invalid("at")
    assert await stored(engine, fridge) == before
    assert len((await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]) == 1
    await events.settle()


async def test_an_instant_a_minute_ahead_is_in_the_future_and_422(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()

    response = await as_of(client, fridge, datetime.now(UTC) + timedelta(minutes=1))

    assert response.status_code == 422
    assert response.json() == invalid("at")


async def test_validation_of_at_comes_before_the_fridge_lookup(client: AsyncClient) -> None:
    response = await as_of(client, "nope", "yesterday")

    assert response.status_code == 422
    assert response.json() == invalid("at")


# --- the calendar -----------------------------------------------------------------------------


def month_before_last() -> tuple[str, date, int]:
    """A whole past month, with the key, its first day and its length."""
    first = (datetime.now(UTC).date().replace(day=1) - timedelta(days=40)).replace(day=1)
    return f"{first:%Y-%m}", first, calendar.monthrange(first.year, first.month)[1]


def at_midnight(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=UTC)


async def test_the_calendar_counts_notes_per_utc_day_across_month_boundaries(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    key, first, length = month_before_last()
    start = at_midnight(first)
    end = start + timedelta(days=length)
    pinned_at = [
        start - EPS,  # the last instant of the previous month
        start,
        start + timedelta(hours=23, minutes=59, seconds=59),
        start + timedelta(days=1, hours=12),
        # 23:30 at UTC-5 on the 2nd is 04:30 UTC on the 3rd: the day is the UTC one.
        (start + timedelta(days=2, hours=4, minutes=30)).astimezone(timezone(timedelta(hours=-5))),
        end - EPS,  # the last instant of the month
        end,  # the first instant of the next month
    ]
    for moment in pinned_at:
        await insert_note(engine, fridge, created_at=moment, expires_at=moment + WEEK)
    await insert_note(
        engine, fridge, status="fallen", created_at=start + timedelta(days=1), fell_at=start + WEEK
    )
    await insert_note(
        engine, fridge, status="hidden", created_at=start + timedelta(days=1, hours=1)
    )
    await insert_note(
        engine, fridge, created_at=start + timedelta(days=4), expires_at=start + timedelta(days=5)
    )
    other = await make_fridge()
    await insert_note(engine, other, created_at=start + timedelta(days=4))

    response = await calendar_of(client, fridge, key)

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"days"}
    assert [day["date"] for day in body["days"]] == [
        (first + timedelta(days=n)).isoformat() for n in range(length)
    ]
    assert all(set(day) == {"date", "note_count", "visitors"} for day in body["days"])
    assert all(day["visitors"] == 0 for day in body["days"])
    counts = {day["date"]: day["note_count"] for day in body["days"]}
    expected = {
        first.isoformat(): 2,
        (first + timedelta(days=1)).isoformat(): 2,  # one fell, one hidden is not counted
        (first + timedelta(days=2)).isoformat(): 1,
        (first + timedelta(days=4)).isoformat(): 1,  # an expired note was still pinned that day
        (first + timedelta(days=length - 1)).isoformat(): 1,
    }
    assert counts == {date_: expected.get(date_, 0) for date_ in counts}
    previous = await calendar_of(client, fridge, f"{first - timedelta(days=1):%Y-%m}")
    assert previous.json()["days"][-1]["note_count"] == 1
    following = await calendar_of(client, fridge, f"{first + timedelta(days=length):%Y-%m}")
    assert following.json()["days"][0]["note_count"] == 1


async def test_the_current_month_lists_the_days_up_to_today(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    await pin(client, fridge)
    await pin(client, fridge)
    today = datetime.now(UTC).date()

    response = await calendar_of(client, fridge, f"{today:%Y-%m}")

    assert response.status_code == 200
    days = response.json()["days"]
    assert [day["date"] for day in days][0] == today.replace(day=1).isoformat()
    assert len(days) == today.day
    assert days[-1] == {"date": today.isoformat(), "note_count": 2, "visitors": 0}
    assert sum(day["note_count"] for day in days) == 2


async def test_a_month_before_the_fridge_existed_lists_its_days_with_nothing_pinned(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()

    response = await calendar_of(client, fridge, "2020-02")

    assert response.status_code == 200
    days = response.json()["days"]
    assert len(days) == 29  # a leap year
    assert days[0] == {"date": "2020-02-01", "note_count": 0, "visitors": 0}
    assert days[-1]["date"] == "2020-02-29"
    assert sum(day["note_count"] for day in days) == 0


async def test_a_calendar_of_an_unknown_fridge_is_404(client: AsyncClient) -> None:
    response = await calendar_of(client, "nope", "2020-02")

    assert response.status_code == 404
    assert response.json() == {"error": {"code": "fridge_not_found"}}


def next_month() -> str:
    first = (datetime.now(UTC).date().replace(day=1) + timedelta(days=32)).replace(day=1)
    return f"{first:%Y-%m}"


INVALID_MONTHS = {
    "month 13": "2026-13",
    "month 00": "2026-00",
    "one digit month": "2026-1",
    "two digit year": "26-01",
    "a whole date": "2026-01-01",
    "empty": "",
    "garbage": "december",
    "year zero": "0000-01",
    "padded": " 2026-01",
    "future month": next_month(),
    "far future": "9999-12",
}


@pytest.mark.parametrize("month", list(INVALID_MONTHS.values()), ids=list(INVALID_MONTHS))
async def test_an_invalid_month_is_422_and_changes_nothing(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, month: str
) -> None:
    fridge = await make_fridge()
    await pin(client, fridge)
    before = await stored(engine, fridge)

    response = await calendar_of(client, fridge, month)

    assert response.status_code == 422
    assert response.json() == invalid("month")
    assert await stored(engine, fridge) == before


async def test_a_calendar_without_month_is_422_on_month(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()

    response = await client.get(f"/api/fridges/{fridge.slug}/calendar")

    assert response.status_code == 422
    assert response.json() == invalid("month")
