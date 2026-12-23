"""Durable probes from the independent T5 verification of the WebSocket gateway.

Two app instances (= two uvicorn workers) share one database, as in test_ws_events; the helpers
are the ones of ws_support.
"""

import asyncio
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from starlette.websockets import WebSocketDisconnect

from app.infrastructure.pg_listener import APPLICATION_NAME, asyncpg_dsn
from tests.conftest import NewFridge, Workers
from tests.ws_support import connect, listed, pin_ok


def test_twenty_concurrent_pins_on_a_capacity_3_fridge_converge_on_both_instances(
    workers: Workers, new_fridge: NewFridge
) -> None:
    capacity, pins = 3, 20
    fridge = new_fridge(capacity=capacity)
    a, b = workers(), workers()
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()

        with ThreadPoolExecutor(max_workers=10) as pool:
            futures = [pool.submit(pin_ok, (a, b)[i % 2], fridge.slug) for i in range(pins)]
            notes = [future.result() for future in futures]

        total = pins + (pins - capacity)
        seen_a = [on_a.recv_note_event() for _ in range(total)]
        seen_b = [on_b.recv_note_event() for _ in range(total)]
        assert on_a.collect(0.3) == on_b.collect(0.3) == []

    assert seen_a == seen_b, "both instances announce the same sequence"
    position = {m["note"]["id"]: i for i, m in enumerate(seen_a) if m["type"] == "note.pinned"}
    assert sorted(position) == sorted(n["id"] for n in notes)
    fallen = [(i, m["id"]) for i, m in enumerate(seen_a) if m["type"] == "note.fallen"]
    assert len(fallen) == pins - capacity
    assert all(position[note_id] < i for i, note_id in fallen), "every fall follows its own pin"
    survivors = {n["id"] for n in listed(a, fridge.slug)}
    assert survivors == set(position) - {note_id for _, note_id in fallen}
    assert len(survivors) == capacity


def _listener_pids(database_url: str) -> set[int]:
    """Backends that are some instance's listener connection."""

    async def query() -> set[int]:
        import asyncpg  # type: ignore[import-untyped]

        connection = await asyncpg.connect(asyncpg_dsn(database_url))
        try:
            rows = await connection.fetch(
                "SELECT pid FROM pg_stat_activity WHERE application_name = $1", APPLICATION_NAME
            )
            return {int(row["pid"]) for row in rows}
        finally:
            await connection.close()

    return asyncio.run(query())


def _terminate(database_url: str, pids: set[int]) -> None:
    """Terminate exactly these backends, never another instance's listener."""

    async def kill() -> None:
        import asyncpg  # type: ignore[import-untyped]

        connection = await asyncpg.connect(asyncpg_dsn(database_url))
        try:
            await connection.execute(
                "SELECT pg_terminate_backend(pid) FROM unnest($1::int[]) AS pid", sorted(pids)
            )
        finally:
            await connection.close()

    asyncio.run(kill())


def test_losing_one_instances_listener_closes_only_its_sockets_and_it_recovers(
    workers: Workers, new_fridge: NewFridge, database_url: str
) -> None:
    fridge = new_fridge()
    before = _listener_pids(database_url)
    a = workers()
    a_pids = _listener_pids(database_url) - before
    b = workers()
    b_pids = _listener_pids(database_url) - before - a_pids
    assert len(a_pids) == 1 and len(b_pids) == 1
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()

        _terminate(database_url, a_pids)

        assert on_a.close_code() == 1012
        # The other instance kept its listener, so its socket is still open and hears pins.
        note = pin_ok(b, fridge.slug)
        assert on_b.recv_note_event() == {"type": "note.pinned", "note": note}
    assert _listener_pids(database_url) >= b_pids

    deadline = time.monotonic() + 15
    while True:
        with connect(a, fridge.slug) as again:
            again.joined()
            note = pin_ok(b, fridge.slug)
            try:
                assert again.recv_note_event(timeout=1.5) == {"type": "note.pinned", "note": note}
                break
            except TimeoutError:
                # This instance's listener is still reconnecting (backoff): try again.
                assert time.monotonic() < deadline, "the listener never came back"


@pytest.mark.parametrize("slug", ["%00", "a%00b", "UPPER", "x" * 65])
def test_a_slug_that_cannot_name_a_fridge_closes_with_4404(workers: Workers, slug: str) -> None:
    a = workers()

    with pytest.raises(WebSocketDisconnect) as closed, connect(a, slug) as socket:
        socket.recv()

    assert closed.value.code == 4404
