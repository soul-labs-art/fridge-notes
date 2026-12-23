import asyncio
import hashlib
import hmac
import logging
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import IP_HASH_SECRET, BuildClient, EventLog, FridgeFixture, MakeFridge
from tests.test_notes_api import count_notes, insert_note, note_in

IP_A = "203.0.113.9"
IP_B = "198.51.100.77"
PEER = "198.51.100.7"


def hash_of(ip: str) -> bytes:
    return hmac.new(IP_HASH_SECRET.encode(), ip.encode(), hashlib.sha256).digest()


async def pin(
    client: AsyncClient, fridge: FridgeFixture, ip: str | None = None, **overrides: Any
) -> Response:
    headers = {"X-Forwarded-For": ip} if ip else {}
    return await client.post(
        f"/api/fridges/{fridge.slug}/notes", json=note_in(**overrides), headers=headers
    )


async def author_hashes(engine: AsyncEngine, fridge: FridgeFixture) -> list[bytes]:
    async with engine.connect() as conn:
        result = await conn.execute(
            text("SELECT author_hash FROM notes WHERE fridge_id = :id ORDER BY z"),
            {"id": fridge.id},
        )
        return [row.author_hash for row in result]


def assert_rate_limited(response: Response, low: int, high: int) -> int:
    assert response.status_code == 429
    retry_after = response.json()["error"]["retry_after"]
    assert response.json() == {"error": {"code": "rate_limited", "retry_after": retry_after}}
    assert response.headers["retry-after"] == str(retry_after)
    assert low <= retry_after <= high
    return int(retry_after)


async def test_author_hash_is_the_hmac_of_the_client_ip_and_differs_per_ip(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()

    assert (await pin(client, fridge, IP_A)).status_code == 201
    assert (await pin(client, fridge, IP_B)).status_code == 201

    stored = await author_hashes(engine, fridge)
    assert stored == [hash_of(IP_A), hash_of(IP_B)]
    assert stored[0] != stored[1]
    assert all(len(h) == 32 for h in stored)
    assert IP_A.encode() not in stored[0] and IP_B.encode() not in stored[1]


async def test_raw_ip_is_never_stored_or_logged(
    client: AsyncClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    caplog: pytest.LogCaptureFixture,
) -> None:
    fridge = await make_fridge()
    caplog.set_level(logging.DEBUG)

    created = await pin(client, fridge, IP_A)
    limited = await pin(client, fridge, IP_A)

    assert (created.status_code, limited.status_code) == (201, 429)
    assert IP_A not in caplog.text
    assert IP_A not in created.text + limited.text
    async with engine.connect() as conn:
        row = (
            await conn.execute(
                text("SELECT n::text FROM notes n WHERE fridge_id = :id"), {"id": fridge.id}
            )
        ).scalar_one()
    assert IP_A not in row


async def test_x_forwarded_for_is_ignored_unless_a_proxy_is_trusted(
    build_client: BuildClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    client = await build_client(peer=PEER)

    first = await pin(client, fridge, IP_A)
    spoofed = await pin(client, fridge, IP_B)

    assert first.status_code == 201
    assert_rate_limited(spoofed, 1, 30)
    assert await author_hashes(engine, fridge) == [hash_of(PEER)]


@pytest.mark.parametrize(
    ("hops", "xff", "expected"),
    [
        (1, [IP_A], IP_A),
        (1, ["6.6.6.6, " + IP_A], IP_A),
        (1, ["6.6.6.6", IP_A], IP_A),
        (2, ["6.6.6.6, " + IP_A + ", 10.0.0.1"], IP_A),
        (1, ["2001:DB8::1"], "2001:db8::1"),
        (2, [IP_A], PEER),
        (1, [], PEER),
        (1, ["not-an-ip"], PEER),
    ],
    ids=[
        "one-hop",
        "spoofed-prefix-ignored",
        "two-header-lines",
        "two-hops",
        "ipv6-normalised",
        "shorter-than-hops",
        "no-header",
        "garbage-entry",
    ],
)
async def test_trusted_proxy_hops_pick_the_entry_from_the_right(
    build_client: BuildClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    hops: int,
    xff: list[str],
    expected: str,
) -> None:
    fridge = await make_fridge()
    client = await build_client(peer=PEER, trusted_proxy_hops=hops)

    response = await client.post(
        f"/api/fridges/{fridge.slug}/notes",
        json=note_in(),
        headers=[("X-Forwarded-For", value) for value in xff],
    )

    assert response.status_code == 201
    assert await author_hashes(engine, fridge) == [hash_of(expected)]


async def test_second_note_within_30_seconds_is_429_and_stores_nothing(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, events: EventLog
) -> None:
    fridge = await make_fridge()
    assert (await pin(client, fridge, IP_A)).status_code == 201

    limited = await pin(client, fridge, IP_A)

    assert_rate_limited(limited, 1, 30)
    assert await count_notes(engine, fridge) == 1
    await events.settle()
    assert len(events) == 1
    assert (await pin(client, fridge, IP_B)).status_code == 201


@pytest.mark.parametrize(
    ("age", "allowed"), [(31, True), (20, False)], ids=["after-30s", "within-30s"]
)
async def test_the_30_second_window_is_measured_from_the_stored_note(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, age: int, allowed: bool
) -> None:
    fridge = await make_fridge()
    created_at = datetime.now(UTC) - timedelta(seconds=age)
    await insert_note(engine, fridge, created_at=created_at, author_hash=hash_of(IP_A))

    response = await pin(client, fridge, IP_A)

    if allowed:
        assert response.status_code == 201
    else:
        assert_rate_limited(response, 1, 30 - age)
        assert await count_notes(engine, fridge) == 1


@pytest.mark.parametrize("status", ["visible", "hidden", "fallen"])
async def test_the_limit_counts_stored_notes_whatever_their_status(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, status: str
) -> None:
    fridge = await make_fridge()
    created_at = datetime.now(UTC) - timedelta(seconds=10)
    await insert_note(
        engine, fridge, status=status, created_at=created_at, author_hash=hash_of(IP_A)
    )

    assert_rate_limited(await pin(client, fridge, IP_A), 1, 20)


async def test_the_eleventh_note_within_an_hour_is_429(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    now = datetime.now(UTC)
    # Nine notes 5 minutes apart (never two within 30 s); the oldest is 3500 s old.
    for i in range(9):
        await insert_note(
            engine,
            fridge,
            created_at=now - timedelta(seconds=3500 - 300 * i),
            author_hash=hash_of(IP_A),
        )

    tenth = await pin(client, fridge, IP_A)
    eleventh = await pin(client, fridge, IP_A)

    assert tenth.status_code == 201
    # The 30 s rule alone would say <= 30: the hourly rule waits for the 3500 s old note to leave.
    assert_rate_limited(eleventh, 90, 100)
    assert await count_notes(engine, fridge) == 10


async def test_notes_older_than_an_hour_do_not_count(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine
) -> None:
    fridge = await make_fridge()
    now = datetime.now(UTC)
    for i in range(10):
        await insert_note(
            engine,
            fridge,
            created_at=now - timedelta(seconds=3700 + 60 * i),
            author_hash=hash_of(IP_A),
        )

    assert (await pin(client, fridge, IP_A)).status_code == 201


async def test_concurrent_pins_from_one_visitor_cannot_slip_past_the_limit(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, events: EventLog
) -> None:
    fridge = await make_fridge()

    responses = await asyncio.gather(*(pin(client, fridge, IP_A) for _ in range(20)))

    assert sorted(r.status_code for r in responses) == [201] + [429] * 19
    assert await count_notes(engine, fridge) == 1
    await events.settle()
    assert len(events) == 1


@pytest.mark.parametrize(
    ("setting", "ages"),
    [("notes_per_hour", [100, 200]), ("note_interval_seconds", [45])],
)
async def test_note_limits_come_from_settings(
    build_client: BuildClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    setting: str,
    ages: list[int],
) -> None:
    fridge = await make_fridge()
    value = 2 if setting == "notes_per_hour" else 60
    client = await build_client(trusted_proxy_hops=1, **{setting: value})
    for age in ages:
        created_at = datetime.now(UTC) - timedelta(seconds=age)
        await insert_note(engine, fridge, created_at=created_at, author_hash=hash_of(IP_A))

    # The defaults (30 s, 10 per hour) would accept this pin.
    assert_rate_limited(await pin(client, fridge, IP_A), 1, 3600)
    assert await count_notes(engine, fridge) == len(ages)


REJECTED = [
    # Spanish
    "puta",
    "Eres una PUTA!!",
    "Pútá",
    "puuuuuta",
    "put4",
    "hij0put4",
    "malp4rido",
    "m@lparido",
    "gonorrea",
    "te voy a matar, maricón",
    "mátate",
    # English
    "nigger",
    "N1GG3R",
    "niggggger",
    "f4ggot",
    "you total cunt",
    "kill yourself",
    "K1LL    y0urself",
]


@pytest.mark.parametrize("body", REJECTED)
async def test_filtered_text_is_text_rejected_and_stores_nothing(
    client: AsyncClient,
    make_fridge: MakeFridge,
    engine: AsyncEngine,
    events: EventLog,
    body: str,
) -> None:
    fridge = await make_fridge()
    payload = {
        "body": body,
        "x": 0.25,
        "y": 0.5,
        "rotation": 0.0,
        "color": "red",
        "font": "caveat",
    }

    response = await pin(client, fridge, IP_A, texts=[payload])

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "text_rejected"}}
    assert await count_notes(engine, fridge) == 0
    await events.settle()
    assert events == []
    # A rejected note stores nothing, so it does not use up the visitor's rate limit.
    assert (await pin(client, fridge, IP_A)).status_code == 201


ACCEPTED = [
    "Scunthorpe is lovely",
    "A class assassin passes the bypass",
    "Niger and Nigeria",
    "Charles Dickens and Cockburn Street",
    "Cómputo, reputación e imputación",
    "retardo en el tren",
    "Quiero un poco de spice",
    "Tengo 4 gatos, 3 perros y 5 años. Hello 2026!",
    "Se me acabó la gasolina",
    "Te quiero mucho, bonita 🌸",
    "Gracias, Kike",
]


@pytest.mark.parametrize("body", ACCEPTED)
async def test_clean_text_with_similar_substrings_is_accepted(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, body: str
) -> None:
    fridge = await make_fridge()
    payload = {
        "body": body,
        "x": 0.25,
        "y": 0.5,
        "rotation": 0.0,
        "color": "red",
        "font": "caveat",
    }

    response = await pin(client, fridge, texts=[payload])

    assert response.status_code == 201
    assert response.json()["texts"][0]["body"] == body
    assert await count_notes(engine, fridge) == 1
