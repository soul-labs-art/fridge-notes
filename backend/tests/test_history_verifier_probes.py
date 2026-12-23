"""Durable probes from the independent T10 verification of the as-of view and the calendar.

Exact instants, one microsecond either side of every boundary, through the HTTP interface.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import MakeFridge
from tests.test_hardening_api import text_in
from tests.test_notes_api import insert_note, note_in

EPS = timedelta(microseconds=1)
WEEK = timedelta(days=7)


async def listed_at(client: AsyncClient, slug: str, at: datetime) -> list[str]:
    response = await client.get(f"/api/fridges/{slug}/notes", params={"at": at.isoformat()})
    assert response.status_code == 200, response.text
    return [note["id"] for note in response.json()["notes"]]


async def test_creation_is_inclusive_and_fall_and_expiry_are_exclusive_to_the_microsecond(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    base = datetime.now(UTC).replace(microsecond=250000) - timedelta(days=5)
    created, fell, expires = base, base + timedelta(hours=1), base + timedelta(hours=2)
    fallen = await insert_note(
        engine, fridge, status="fallen", created_at=created, expires_at=base + WEEK, fell_at=fell
    )
    expiring = await insert_note(engine, fridge, created_at=created, expires_at=expires)

    assert await listed_at(client, fridge.slug, created - EPS) == []
    assert await listed_at(client, fridge.slug, created) == [fallen, expiring]
    assert await listed_at(client, fridge.slug, created + EPS) == [fallen, expiring]
    assert await listed_at(client, fridge.slug, fell - EPS) == [fallen, expiring]
    assert await listed_at(client, fridge.slug, fell) == [expiring]
    assert await listed_at(client, fridge.slug, fell + EPS) == [expiring]
    assert await listed_at(client, fridge.slug, expires - EPS) == [expiring]
    assert await listed_at(client, fridge.slug, expires) == []
    assert await listed_at(client, fridge.slug, expires + EPS) == []


async def test_the_calendar_groups_by_utc_day_across_a_month_boundary_and_skips_hidden(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    first = (datetime.now(UTC).date().replace(day=1) - timedelta(days=50)).replace(day=1)
    boundary = datetime(first.year, first.month, 1, tzinfo=UTC)
    for moment, status in (
        (boundary - EPS, "visible"),
        (boundary - EPS, "hidden"),
        (boundary, "visible"),
        (boundary, "hidden"),
        (boundary + timedelta(hours=23, minutes=59, seconds=59, microseconds=999999), "visible"),
        (boundary + timedelta(days=1), "visible"),
    ):
        await insert_note(
            engine, fridge, status=status, created_at=moment, expires_at=moment + WEEK
        )
    last_month = boundary - timedelta(days=1)

    this = await client.get(
        f"/api/fridges/{fridge.slug}/calendar", params={"month": f"{first:%Y-%m}"}
    )
    before = await client.get(
        f"/api/fridges/{fridge.slug}/calendar", params={"month": f"{last_month:%Y-%m}"}
    )

    counts = [day["note_count"] for day in this.json()["days"]]
    assert counts[:3] == [2, 1, 0]
    assert sum(counts) == 3
    assert before.json()["days"][-1] == {
        "date": last_month.date().isoformat(),
        "note_count": 1,
        "visitors": 0,
    }


INVISIBLE_ONLY = {
    "zero width space": "\u200b",
    "zero width non-joiner": "\u200c",
    "zero width joiner": "\u200d",
    "word joiner": "\u2060",
    "byte order mark": "\ufeff",
    "soft hyphen": "\u00ad",
    "all of them": "\u200b\u200c\u200d\u2060\ufeff\u00ad",
    "mixed with spaces": " \u200b \u200c\t\u200d \n\u2060 \ufeff \u00ad ",
}


@pytest.mark.parametrize("body", list(INVISIBLE_ONLY.values()), ids=list(INVISIBLE_ONLY))
async def test_a_text_of_invisible_characters_only_is_422_on_text_body(
    client: AsyncClient, make_fridge: MakeFridge, body: str
) -> None:
    fridge = await make_fridge()

    response = await client.post(
        f"/api/fridges/{fridge.slug}/notes", json=note_in(texts=[text_in(body)])
    )

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "invalid_note", "field": "texts[0].body"}}


CONTROL_CHARACTERS = {
    "trailing NUL": "\x00",
    "NUL inside": "\x00junk",
    "newline": "\n",
    "tab": "\t",
    "escape": "\x1b",
    "delete": "\x7f",
    "C1 control": "\x85",
}


@pytest.mark.parametrize("control", list(CONTROL_CHARACTERS.values()), ids=list(CONTROL_CHARACTERS))
@pytest.mark.parametrize(
    ("route", "param", "valid", "field"),
    [
        ("notes", "at", "2026-12-02T12:00:00Z", "at"),
        ("calendar", "month", "2026-11", "month"),
        ("visitors", "date", "2026-12-01", "date"),
    ],
)
async def test_a_control_character_in_at_month_or_date_is_422_on_that_field(
    client: AsyncClient,
    make_fridge: MakeFridge,
    route: str,
    param: str,
    valid: str,
    field: str,
    control: str,
) -> None:
    fridge = await make_fridge()
    url = f"/api/fridges/{fridge.slug}/{route}"
    assert (await client.get(url, params={param: valid})).status_code == 200

    for value in (valid + control, control + valid):
        response: Response = await client.get(url, params={param: value})

        body: dict[str, Any] = response.json()
        assert response.status_code == 422, (value, response.text)
        assert body == {"error": {"code": "invalid_note", "field": field}}
