"""Presence (how many people are in the kitchen) and ghost cursors, across workers."""

import asyncio
import json
import re
from contextlib import ExitStack
from typing import Any
from uuid import uuid4

from starlette.testclient import TestClient

from tests.conftest import NewFridge, Workers
from tests.ws_support import connect, pin_ok

# No heartbeat within a test: counts must travel on change, and on request when a worker starts.
NO_HEARTBEAT = {"heartbeat_interval": 60.0, "presence_ttl": 120.0}
CURSOR_ID = re.compile(r"^[0-9a-f]{16}$")


def cursor(x: float, y: float) -> dict[str, Any]:
    return {"type": "cursor", "x": x, "y": y}


def test_presence_is_the_number_of_open_sockets_across_workers(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(NO_HEARTBEAT), workers(NO_HEARTBEAT)

    with connect(a, fridge.slug) as first:
        assert first.joined() == 1
        with connect(a, fridge.slug) as second:
            assert second.joined() == 2
            first.recv_presence(2)
            with connect(b, fridge.slug) as third:
                third.recv_presence(3)
                first.recv_presence(3)
                second.recv_presence(3)
            first.recv_presence(2)
            second.recv_presence(2)
        first.recv_presence(1)


def test_a_worker_that_starts_later_learns_the_count_without_waiting_for_a_heartbeat(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a = workers(NO_HEARTBEAT)
    with connect(a, fridge.slug) as one, connect(a, fridge.slug) as two:
        one.recv_presence(2)
        two.recv_presence(2)
        late = workers(NO_HEARTBEAT)

        with connect(late, fridge.slug) as third:
            third.recv_presence(3, timeout=3)
            one.recv_presence(3, timeout=3)


def test_kitchen_lists_stationary_visitors_across_workers_with_their_cursor_ids(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(NO_HEARTBEAT), workers(NO_HEARTBEAT)
    target = f"{fridge.slug}?kitchen=1"

    with connect(a, target) as first:
        solo = first.recv_type("presence")
        you = solo["you"]
        assert CURSOR_ID.fullmatch(you)
        assert solo == {"type": "presence", "count": 1, "members": [you], "you": you}

        with connect(b, target) as second:
            remote = second.recv_type("presence")
            peer = remote["you"]
            assert CURSOR_ID.fullmatch(peer)
            assert peer != you
            assert remote["count"] == 2
            assert set(remote["members"]) == {you, peer}
            together = first.recv_type("presence")
            assert together["you"] == you
            assert set(together["members"]) == {you, peer}

            second.send_json(cursor(0.3, 0.7))
            assert first.recv_type("cursors")["cursors"] == [{"id": peer, "x": 0.3, "y": 0.7}]
        assert first.recv_type("presence") == solo


def test_presence_is_counted_per_fridge(workers: Workers, new_fridge: NewFridge) -> None:
    kitchen, garage = new_fridge(), new_fridge()
    a, b = workers(NO_HEARTBEAT), workers(NO_HEARTBEAT)
    with connect(a, kitchen.slug) as in_kitchen, connect(b, garage.slug) as in_garage:
        in_kitchen.recv_presence(1)
        in_garage.recv_presence(1)

        # Neither count moved: nothing but silence after the greetings.
        assert in_kitchen.collect(0.6, ignore=("visitors",)) == []
        assert in_garage.collect(0.1, ignore=("visitors",)) == []


def test_the_count_of_a_crashed_worker_disappears_after_the_ttl(
    workers: Workers, new_fridge: NewFridge, database_url: str
) -> None:
    fridge = new_fridge()
    a = workers()  # the default test timings: heartbeat 0.2 s, ttl 1 s
    announcement = json.dumps(
        {"type": "presence", "worker": "crashed-worker", "fridge_id": str(fridge.id), "count": 2}
    )
    with connect(a, fridge.slug) as socket:
        assert socket.joined() == 1

        _notify_live(a, database_url, announcement)

        socket.recv_presence(3)
        # That worker never speaks again, as if it had been killed.
        socket.recv_presence(1)


def test_heartbeats_keep_a_live_workers_count_past_the_ttl(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()  # ttl 1 s, heartbeat 0.2 s
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.recv_presence(2)
        on_b.recv_presence(2)

        # 2.5 s is more than twice the ttl: without heartbeats the count would flap.
        assert on_a.collect(2.5, ignore=("visitors",)) == []
        assert on_b.collect(0.1, ignore=("visitors",)) == []


def _notify_live(client: TestClient, database_url: str, payload: str) -> None:
    from app.infrastructure.pg_listener import asyncpg_dsn

    async def notify() -> None:
        import asyncpg  # type: ignore[import-untyped]

        connection = await asyncpg.connect(asyncpg_dsn(database_url))
        try:
            await connection.execute("SELECT pg_notify('fridge_live', $1)", payload)
        finally:
            await connection.close()

    client.portal.call(notify)  # type: ignore[union-attr]


def test_cursors_reach_every_other_socket_on_every_worker_and_never_the_sender(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    with (
        connect(a, fridge.slug) as sender,
        connect(a, fridge.slug) as neighbour,
        connect(b, fridge.slug) as far,
    ):
        for socket in (sender, neighbour, far):
            socket.recv_presence(3)

        sender.send_json(cursor(0.25, 0.75))

        near, remote = neighbour.recv_type("cursors"), far.recv_type("cursors")
        assert near == remote
        assert set(near) == {"type", "cursors"}
        [entry] = near["cursors"]
        assert set(entry) == {"id", "x", "y"}
        assert (entry["x"], entry["y"]) == (0.25, 0.75)
        assert CURSOR_ID.match(entry["id"])
        assert sender.collect(0.5) == [], "a socket never receives its own cursor"

        neighbour.send_json(cursor(0.5, 0.5))
        reply = sender.recv_type("cursors")
        assert [c["id"] for c in reply["cursors"]] == [reply["cursors"][0]["id"]]
        assert reply["cursors"][0]["id"] != entry["id"]
        assert far.recv_type("cursors")["cursors"][0]["id"] == reply["cursors"][0]["id"]


def test_cursor_ids_are_random_per_connection_and_not_derived_from_the_visitor(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a = workers()
    ids: list[str] = []
    with connect(a, fridge.slug) as watcher:
        watcher.joined()
        for _ in range(3):  # the same visitor (same peer, same address) connects three times
            with connect(a, fridge.slug) as visitor:
                visitor.joined()
                visitor.send_json(cursor(0.5, 0.5))
                ids.append(watcher.recv_type("cursors")["cursors"][0]["id"])

    assert len(set(ids)) == 3
    assert all(CURSOR_ID.match(i) for i in ids)


def test_cursors_stay_inside_their_fridge(workers: Workers, new_fridge: NewFridge) -> None:
    kitchen, garage = new_fridge(), new_fridge()
    a, b = workers(), workers()
    with (
        connect(a, kitchen.slug) as mover,
        connect(a, kitchen.slug) as roommate,
        connect(b, garage.slug) as elsewhere,
    ):
        roommate.joined()
        elsewhere.joined()

        mover.send_json(cursor(0.1, 0.2))

        assert roommate.recv_type("cursors")["cursors"][0]["x"] == 0.1
        assert elsewhere.collect(0.5) == []


def test_cursors_are_throttled_per_socket_and_the_excess_is_dropped(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a = workers({"cursor_min_interval": 30.0})
    with connect(a, fridge.slug) as mover, connect(a, fridge.slug) as watcher:
        watcher.recv_presence(2)

        for step in range(1, 7):
            mover.send_json(cursor(step / 10, 0.5))

        seen = [c for m in watcher.collect(1.0) for c in m["cursors"]]
        assert [c["x"] for c in seen] == [0.1], "only the first of the burst got through"
        # Dropping is silent: the mover is neither closed nor told off, and the watcher is fine.
        assert mover.collect(0.2) == []
        mover.send_json(cursor(0.9, 0.9))
        assert mover.collect(0.2) == []


def test_a_worker_sends_the_latest_positions_of_its_sockets_in_one_batch(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers({"cursor_batch_interval": 0.6, "cursor_min_interval": 0.0}), workers()
    with (
        connect(a, fridge.slug) as one,
        connect(a, fridge.slug) as two,
        connect(a, fridge.slug) as three,
        connect(b, fridge.slug) as observer,
    ):
        for socket in (one, two, three, observer):
            socket.recv_presence(4)

        one.send_json(cursor(0.1, 0.1))
        two.send_json(cursor(0.2, 0.2))
        one.send_json(cursor(0.3, 0.3))  # supersedes the first position of `one`
        three.send_json(cursor(0.4, 0.4))

        batches = observer.collect(2.0)
        assert [m["type"] for m in batches] == ["cursors"], "one notification for the whole batch"
        positions = sorted((c["x"], c["y"]) for c in batches[0]["cursors"])
        assert positions == [(0.2, 0.2), (0.3, 0.3), (0.4, 0.4)]
        assert len({c["id"] for c in batches[0]["cursors"]}) == 3


def test_a_cursor_whose_socket_left_before_the_batch_never_appears(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a = workers({"cursor_batch_interval": 0.5})
    with connect(a, fridge.slug) as watcher:
        watcher.joined()
        with connect(a, fridge.slug) as leaver:
            leaver.joined()
            leaver.send_json(cursor(0.5, 0.5))

        assert watcher.collect(1.5) == []


def test_pinning_keeps_working_next_to_cursor_traffic(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a = workers()
    with connect(a, fridge.slug) as mover, connect(a, fridge.slug) as watcher:
        watcher.recv_presence(2)
        mover.send_json(cursor(0.5, 0.5))

        note = pin_ok(a, fridge.slug)

        messages = watcher.collect(0.6)
        assert {"type": "note.pinned", "note": note} in messages
        assert all(m["type"] in {"note.pinned", "cursors"} for m in messages)


class StuckSocket:
    """A client whose connection accepts nothing: every send waits forever."""

    def __init__(self) -> None:
        self.closed_with: int | None = None
        self._never = asyncio.Event()

    async def send_text(self, data: str) -> None:
        await self._never.wait()

    async def close(self, code: int = 1000) -> None:
        self.closed_with = code


async def test_a_socket_that_cannot_keep_up_is_closed_without_blocking_the_others() -> None:
    from app.api.realtime import Connection, CursorThrottle

    stuck = StuckSocket()
    slow = Connection(stuck, uuid4(), CursorThrottle(0.0), max_queue=4)
    slow.start()
    healthy_sent: list[str] = []

    class Quick(StuckSocket):
        async def send_text(self, data: str) -> None:
            healthy_sent.append(data)

    fine = Connection(Quick(), uuid4(), CursorThrottle(0.0), max_queue=4)
    fine.start()

    for n in range(10):
        slow.push(str(n))
        fine.push(str(n))
        await asyncio.sleep(0)
    await asyncio.sleep(0.1)

    assert stuck.closed_with == 1013
    assert healthy_sent == [str(n) for n in range(10)]
    await slow.stop()
    await fine.stop()


def test_the_throttle_lets_at_most_15_per_second_through() -> None:
    from app.api.realtime import CursorThrottle, RealtimeTimings

    assert RealtimeTimings().cursor_min_interval == 1 / 15
    throttle = CursorThrottle(RealtimeTimings().cursor_min_interval)

    accepted = [t for t in (i / 100 for i in range(300)) if throttle.allow(t)]  # 100 Hz, 3 s

    assert 40 <= len(accepted) <= 45  # 15 Hz over 3 s is 45 at most
    assert all(
        later - earlier >= 1 / 15 - 1e-9
        for earlier, later in zip(accepted, accepted[1:], strict=False)
    )


def test_cursor_positions_are_rounded_so_a_full_batch_always_fits_in_one_notify(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a = workers({"cursor_min_interval": 0.0, "cursor_batch_interval": 0.3})
    with connect(a, fridge.slug) as watcher, ExitStack() as movers:
        watcher.joined()
        sockets = [movers.enter_context(connect(a, fridge.slug)) for _ in range(101)]
        sockets[0].send_json(cursor(1 / 3, 2 / 3))
        assert watcher.recv_type("cursors")["cursors"][0]["x"] == 0.3333
        for socket in sockets:
            socket.send_json(cursor(1.2345678901234567e-100, 1.2345678901234567e-100))

        # 101 cursors with the longest floats a client can send: more than one NOTIFY of 8000
        # bytes unless positions are rounded; every cursor still has to arrive.
        batches = watcher.collect(3.0)

        received = [c for batch in batches for c in batch["cursors"]]
        assert len(received) == 101
        assert {(c["x"], c["y"]) for c in received} == {(0.0, 0.0)}
        assert len(batches) == 2, "101 cursors are sent as 100 + 1"
