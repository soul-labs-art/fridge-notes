"""WebSocket gateway: note events fan out to every socket of the fridge on every worker."""

import json
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from starlette.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.domain.events import NoteHidden, NotePinned
from tests.conftest import NewFridge, Workers
from tests.test_hardening_api import text_in
from tests.test_notes_api import NOTE_KEYS, note_in, sticker, stroke
from tests.ws_support import connect, listed, new_visitor_ip, pin, pin_ok, report


def test_a_pin_reaches_sockets_on_the_same_worker_and_on_a_second_one(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()

        from_a = pin_ok(a, fridge.slug)
        from_b = pin_ok(b, fridge.slug)

        stored = listed(a, fridge.slug)
        assert stored == [from_a, from_b]
        for socket in (on_a, on_b):
            assert socket.recv_note_event() == {"type": "note.pinned", "note": from_a}
            assert socket.recv_note_event() == {"type": "note.pinned", "note": from_b}
            assert set(from_a) == NOTE_KEYS
            assert socket.collect(0.3) == []


def test_eviction_delivers_note_fallen_after_the_matching_note_pinned(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge(capacity=2)
    a, b = workers(), workers()
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()
        first, second = pin_ok(a, fridge.slug), pin_ok(a, fridge.slug)
        before = datetime.now(UTC)

        third = pin_ok(b, fridge.slug)

        for socket in (on_a, on_b):
            assert [socket.recv_note_event()["note"]["id"] for _ in range(2)] == [
                first["id"],
                second["id"],
            ]
            pinned = socket.recv_note_event()
            fallen = socket.recv_note_event()
            assert pinned == {"type": "note.pinned", "note": third}
            assert set(fallen) == {"type", "id", "fell_at", "reason"}
            assert (fallen["type"], fallen["id"], fallen["reason"]) == (
                "note.fallen",
                first["id"],
                "capacity",
            )
            assert before <= datetime.fromisoformat(fallen["fell_at"]) <= datetime.now(UTC)
            assert socket.collect(0.3) == []
        assert [n["id"] for n in listed(a, fridge.slug)] == [second["id"], third["id"]]


def test_concurrent_pins_are_announced_in_commit_order_on_every_worker(
    workers: Workers, new_fridge: NewFridge
) -> None:
    capacity, pins = 3, 12
    fridge = new_fridge(capacity=capacity)
    a, b = workers(), workers()
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()

        with ThreadPoolExecutor(max_workers=8) as pool:
            futures = [pool.submit(pin_ok, (a, b)[i % 2], fridge.slug) for i in range(pins)]
            notes = [future.result() for future in futures]

        total = pins + (pins - capacity)
        seen_a = [on_a.recv_note_event() for _ in range(total)]
        seen_b = [on_b.recv_note_event() for _ in range(total)]
        assert on_a.collect(0.3) == on_b.collect(0.3) == []

    assert seen_a == seen_b, "every worker announces the same sequence"
    pinned = [m["note"] for m in seen_a if m["type"] == "note.pinned"]
    fallen = [m for m in seen_a if m["type"] == "note.fallen"]
    assert sorted(n["id"] for n in pinned) == sorted(n["id"] for n in notes)
    assert [n["z"] for n in pinned] == sorted(n["z"] for n in pinned), "pins in commit (z) order"
    position = {m["note"]["id"]: i for i, m in enumerate(seen_a) if m["type"] == "note.pinned"}
    for i, message in enumerate(seen_a):
        if message["type"] == "note.fallen":
            assert position[message["id"]] < i, "a note never falls before it was pinned"
    z_of = {n["id"]: n["z"] for n in pinned}
    assert [z_of[m["id"]] for m in fallen] == sorted(z_of[m["id"]] for m in fallen)
    survivors = {n["id"] for n in listed(a, fridge.slug)}
    assert survivors == set(z_of) - {m["id"] for m in fallen}
    assert len(survivors) == capacity


def test_a_rejected_pin_announces_nothing(workers: Workers, new_fridge: NewFridge) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    visitor = new_visitor_ip()
    headers = {"X-Forwarded-For": visitor}
    url = f"/api/fridges/{fridge.slug}/notes"
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()

        accepted = a.post(url, json=note_in(), headers=headers)
        limited = a.post(url, json=note_in(), headers=headers)
        filtered = pin(a, fridge.slug, texts=[text_in("puta")])
        with_nul = pin(a, fridge.slug, texts=[text_in("a\x00b")])
        empty = a.post(url, json={}, headers={"X-Forwarded-For": new_visitor_ip()})

        assert [r.status_code for r in (accepted, limited, filtered, with_nul, empty)] == [
            201,
            429,
            422,
            422,
            422,
        ]
        for socket in (on_a, on_b):
            pinned = {k: v for k, v in accepted.json().items() if k != "withdraw_key"}
            assert socket.recv_note_event() == {"type": "note.pinned", "note": pinned}
            assert socket.collect(0.5) == []
        assert len(listed(a, fridge.slug)) == 1


def test_work_that_is_rolled_back_announces_nothing_and_work_that_commits_does(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    note_id = uuid4()

    async def announce(commit: bool) -> None:
        async with a.app.state.uow_factory() as uow:  # type: ignore[attr-defined]
            await uow.events.publish(NoteHidden(note_id=note_id, fridge_id=fridge.id))
            if commit:
                await uow.commit()

    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()

        a.portal.call(announce, False)  # type: ignore[union-attr]
        for socket in (on_a, on_b):
            assert socket.collect(0.5) == []

        a.portal.call(announce, True)  # type: ignore[union-attr]
        for socket in (on_a, on_b):
            assert socket.recv_note_event() == {"type": "note.hidden", "id": str(note_id)}


def test_the_third_report_announces_note_hidden_to_every_worker(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()
        target, other = pin_ok(a, fridge.slug), pin_ok(a, fridge.slug)
        for socket in (on_a, on_b):
            socket.recv_note_event()
            socket.recv_note_event()

        first = report(a, fridge.slug, target["id"])
        second = report(b, fridge.slug, target["id"])
        for socket in (on_a, on_b):
            assert socket.collect(0.4) == []
        third = report(a, fridge.slug, target["id"])

        assert [r.json() for r in (first, second, third)] == [
            {"hidden": False},
            {"hidden": False},
            {"hidden": True},
        ]
        for socket in (on_a, on_b):
            assert socket.recv_note_event() == {"type": "note.hidden", "id": target["id"]}
            assert socket.collect(0.3) == []
        assert [n["id"] for n in listed(b, fridge.slug)] == [other["id"]]


def test_a_pin_announced_after_its_note_was_hidden_reaches_no_socket(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()
        target = pin_ok(a, fridge.slug)
        for socket in (on_a, on_b):
            assert socket.recv_note_event() == {"type": "note.pinned", "note": target}
        for _ in range(3):
            report(a, fridge.slug, target["id"])
        for socket in (on_a, on_b):
            assert socket.recv_note_event() == {"type": "note.hidden", "id": target["id"]}

        # The notification of the pin reaches the workers late, when the note is already hidden.
        async def announce_late() -> None:
            async with a.app.state.uow_factory() as uow:  # type: ignore[attr-defined]
                note = await uow.notes.get(UUID(target["id"]))
                assert note is not None
                await uow.events.publish(NotePinned(note))
                await uow.commit()

        a.portal.call(announce_late)  # type: ignore[union-attr]
        for socket in (on_a, on_b):
            assert socket.collect(0.5) == []

        later = pin_ok(b, fridge.slug)
        for socket in (on_a, on_b):
            assert socket.recv_note_event() == {"type": "note.pinned", "note": later}


def test_a_note_far_over_the_notify_limit_still_arrives_complete(
    workers: Workers, new_fridge: NewFridge
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    big = note_in(
        texts=[text_in("a" * 280)],
        drawing={"strokes": [stroke(500) for _ in range(4)], "shapes": []},
        stickers=[sticker(id="1F34E", x=i / 16) for i in range(12)],
    )
    assert len(json.dumps(big)) > 8000
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()

        response = a.post(
            f"/api/fridges/{fridge.slug}/notes",
            json=big,
            headers={"X-Forwarded-For": new_visitor_ip()},
        )

        assert response.status_code == 201
        stored = listed(a, fridge.slug)[0]
        assert len(json.dumps(stored)) > 8000
        for socket in (on_a, on_b):
            assert socket.recv_note_event() == {"type": "note.pinned", "note": stored}


def test_an_unknown_fridge_closes_with_4404(workers: Workers) -> None:
    a = workers()

    with pytest.raises(WebSocketDisconnect) as closed, connect(a, "no-such-fridge") as socket:
        socket.recv()

    assert closed.value.code == 4404


@pytest.mark.parametrize(
    ("origin", "settings"),
    [
        ("http://evil.example", {}),
        ("null", {}),
        ("http://localhost:5174", {}),
        ("https://localhost:5173", {}),
        ("http://localhost:5173", {"cors_origins": ["https://fridge.example"]}),
    ],
    ids=["foreign", "null", "other-port", "other-scheme", "not-configured"],
)
def test_a_foreign_origin_is_refused_and_others_are_unaffected(
    workers: Workers, new_fridge: NewFridge, origin: str, settings: dict[str, Any]
) -> None:
    fridge = new_fridge()
    a = workers(**settings)
    with connect(a, fridge.slug) as bystander:
        assert bystander.joined() == 1

        with pytest.raises(WebSocketDisconnect) as refused, connect(a, fridge.slug, origin=origin):
            pass

        assert refused.value.code == 4403
        note = pin_ok(a, fridge.slug)
        assert bystander.recv_type("note.pinned")["note"] == note
        # The refused socket never counted: no presence change reached the bystander.
        assert bystander.collect(0.4, ignore=("note.pinned",)) == []


@pytest.mark.parametrize(
    ("origin", "settings"),
    [
        (None, {}),
        ("http://localhost:5173", {}),
        ("http://testserver", {}),
        ("https://fridge.example", {"cors_origins": ["https://fridge.example"]}),
    ],
    ids=["no-origin", "configured-cors-origin", "same-origin", "configured-setting"],
)
def test_allowed_origins_connect(
    workers: Workers, new_fridge: NewFridge, origin: str | None, settings: dict[str, Any]
) -> None:
    fridge = new_fridge()
    a = workers(**settings)
    headers = {} if origin is None else {"origin": origin}

    with connect(a, fridge.slug, **headers) as socket:
        assert socket.joined() == 1


BAD_FRAMES: list[tuple[str, str | bytes, int]] = [
    ("not-json", "not json", 4400),
    ("array", "[]", 4400),
    ("string", '"cursor"', 4400),
    ("unknown-type", '{"type":"nope"}', 4400),
    ("no-type", '{"x":0.5,"y":0.5}', 4400),
    ("x-too-big", '{"type":"cursor","x":1.5,"y":0.5}', 4400),
    ("x-negative", '{"type":"cursor","x":-0.1,"y":0.5}', 4400),
    ("x-string", '{"type":"cursor","x":"0.5","y":0.5}', 4400),
    ("x-bool", '{"type":"cursor","x":true,"y":0.5}', 4400),
    ("x-nan", '{"type":"cursor","x":NaN,"y":0.5}', 4400),
    ("y-missing", '{"type":"cursor","x":0.5}', 4400),
    ("extra-key", '{"type":"cursor","x":0.5,"y":0.5,"id":"abc"}', 4400),
    ("binary", b'{"type":"cursor","x":0.5,"y":0.5}', 1003),
    ("over-1-kib", '{"type":"cursor","x":0.5,"y":0.5}' + " " * 1000, 1009),
    ("over-1-kib-multibyte", '{"type":"cursor","x":0.5,"y":0.5,"n":"' + "é" * 500 + '"}', 1009),
]


@pytest.mark.parametrize(
    ("frame", "code"), [(f, c) for _, f, c in BAD_FRAMES], ids=[n for n, _, _ in BAD_FRAMES]
)
def test_a_bad_frame_closes_only_that_socket(
    workers: Workers, new_fridge: NewFridge, frame: str | bytes, code: int
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    with connect(a, fridge.slug) as bystander, connect(b, fridge.slug) as bad:
        bystander.joined()
        bad.joined()
        bystander.recv_presence(2)

        if isinstance(frame, bytes):
            bad.send_bytes(frame)
        else:
            bad.send_text(frame)

        assert bad.close_code() == code
        bystander.recv_presence(1)
        note = pin_ok(b, fridge.slug)
        assert bystander.recv_note_event() == {"type": "note.pinned", "note": note}


def test_a_frame_of_exactly_1_kib_is_accepted(workers: Workers, new_fridge: NewFridge) -> None:
    fridge = new_fridge()
    a = workers()
    frame = '{"type":"cursor","x":0.5,"y":0.5}'
    frame += " " * (1024 - len(frame))
    with connect(a, fridge.slug) as socket:
        socket.joined()

        socket.send_text(frame)

        assert len(frame.encode()) == 1024
        assert socket.collect(0.5) == []
        socket.send_json({"type": "cursor", "x": 0.25, "y": 0.25})  # still open
        assert socket.collect(0.3) == []


def _kill_listeners(client: TestClient, database_url: str) -> None:
    from app.infrastructure.pg_listener import asyncpg_dsn

    async def kill() -> None:
        import asyncpg  # type: ignore[import-untyped]

        connection = await asyncpg.connect(asyncpg_dsn(database_url))
        try:
            await connection.execute(
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                "WHERE application_name = 'fridge-notes-listener' AND pid <> pg_backend_pid()"
            )
        finally:
            await connection.close()

    client.portal.call(kill)  # type: ignore[union-attr]


def test_a_lost_listener_closes_sockets_with_1012_and_recovers(
    workers: Workers, new_fridge: NewFridge, database_url: str
) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    with connect(a, fridge.slug) as on_a, connect(b, fridge.slug) as on_b:
        on_a.joined()
        on_b.joined()

        _kill_listeners(a, database_url)

        # Events during the outage are gone, so clients must reconnect and reload the fridge.
        assert on_a.close_code() == 1012
        assert on_b.close_code() == 1012

    deadline = time.monotonic() + 15
    while True:
        with connect(a, fridge.slug) as again, connect(b, fridge.slug) as other:
            again.joined()
            other.joined()
            note = pin_ok(b, fridge.slug)
            try:
                assert again.recv_note_event(timeout=1.5) == {"type": "note.pinned", "note": note}
                assert other.recv_note_event(timeout=1.5) == {"type": "note.pinned", "note": note}
                break
            except TimeoutError:
                # The listener of the worker is still reconnecting (backoff): try again.
                assert time.monotonic() < deadline, "the listener never came back"
