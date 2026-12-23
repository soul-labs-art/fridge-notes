"""Harness for WebSocket tests: several app instances (= uvicorn workers) on one database.

Every `TestClient` runs its app, lifespan and event loop in its own thread, exactly like a
separate worker process would, so a note pinned through one client reaches the sockets of the
other one only through PostgreSQL.
"""

import itertools
import json
import time
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any, cast

import anyio
from httpx import Response
from starlette.testclient import TestClient, WebSocketTestSession
from starlette.websockets import WebSocketDisconnect

from tests.test_notes_api import note_in

_visitors = itertools.count(1)


def new_visitor_ip() -> str:
    n = next(_visitors)
    return f"10.{n >> 16 & 255}.{n >> 8 & 255}.{n & 255}"


class Socket:
    """A connected client. Every read has a deadline: a regression fails, it never hangs."""

    def __init__(self, session: WebSocketTestSession) -> None:
        self.session = session

    def _message(self, timeout: float) -> dict[str, Any]:
        async def receive() -> dict[str, Any]:
            with anyio.fail_after(timeout):
                # The test session offers no receive with a deadline.
                return cast(dict[str, Any], await self.session._send_rx.receive())

        return self.session.portal.call(receive)

    def recv(self, timeout: float = 5.0) -> dict[str, Any]:
        message = self._message(timeout)
        if message["type"] == "websocket.close":
            raise WebSocketDisconnect(message.get("code", 1000), message.get("reason", ""))
        return cast(dict[str, Any], json.loads(message["text"]))

    def recv_type(self, *types: str, timeout: float = 5.0) -> dict[str, Any]:
        """The next message of one of these types; the others are skipped."""
        while True:
            message = self.recv(timeout)
            if message["type"] in types:
                return message

    def recv_note_event(self, timeout: float = 5.0) -> dict[str, Any]:
        return self.recv_type("note.pinned", "note.fallen", "note.hidden", timeout=timeout)

    def joined(self) -> int:
        """Read the greeting every socket gets on connect: the presence count."""
        first = self.recv()
        assert first["type"] == "presence", first
        return int(first["count"])

    def recv_presence(self, count: int, timeout: float = 5.0) -> None:
        """Wait until the presence count becomes `count` (counts arrive as they change)."""
        seen: list[int] = []
        try:
            while True:
                message = self.recv_type("presence", timeout=timeout)
                seen.append(message["count"])
                if message["count"] == count:
                    return
        except TimeoutError:
            raise AssertionError(f"presence never reached {count}; saw {seen}") from None

    def collect(self, seconds: float, *, ignore: tuple[str, ...] = ("presence",)) -> list[Any]:
        """Everything that arrives within `seconds` apart from the ignored types."""
        received: list[dict[str, Any]] = []
        deadline = time.monotonic() + seconds
        while (remaining := deadline - time.monotonic()) > 0:
            try:
                message = self.recv(timeout=remaining)
            except TimeoutError:
                break
            if message["type"] not in ignore:
                received.append(message)
        return received

    def close_code(self, timeout: float = 5.0) -> int:
        """The code the server closed with (messages still in flight are skipped)."""
        while True:
            try:
                self.recv(timeout)
            except WebSocketDisconnect as closed:
                return int(closed.code)

    def send_json(self, data: Any) -> None:
        self.session.send_json(data)

    def send_text(self, data: str) -> None:
        self.session.send_text(data)

    def send_bytes(self, data: bytes) -> None:
        self.session.send_bytes(data)


def connect(client: TestClient, slug: str, **headers: str) -> Any:
    """Context manager yielding a `Socket`; the handshake errors surface as WebSocketDisconnect."""

    @contextmanager
    def session() -> Iterator[Socket]:
        with client.websocket_connect(f"/ws/fridges/{slug}", headers=headers) as ws:
            yield Socket(ws)

    return session()


def pin(client: TestClient, slug: str, **overrides: Any) -> Response:
    return client.post(
        f"/api/fridges/{slug}/notes",
        json=note_in(**overrides),
        headers={"X-Forwarded-For": new_visitor_ip()},
    )


def pin_ok(client: TestClient, slug: str, **overrides: Any) -> dict[str, Any]:
    response = pin(client, slug, **overrides)
    assert response.status_code == 201, response.text
    return cast(dict[str, Any], response.json())


def report(client: TestClient, slug: str, note_id: str) -> Response:
    return client.post(
        f"/api/fridges/{slug}/notes/{note_id}/reports",
        headers={"X-Forwarded-For": new_visitor_ip()},
    )


def listed(client: TestClient, slug: str) -> list[dict[str, Any]]:
    return cast(list[dict[str, Any]], client.get(f"/api/fridges/{slug}/notes").json()["notes"])
