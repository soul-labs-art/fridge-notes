"""Realtime hub of one worker: the sockets it holds, presence and ghost cursors.

Domain events reach the hub through the in-process bus (the worker's listener loads and delivers
them). Presence and cursors are not domain events and are never stored: every worker announces
what it sees through `LiveSignals`, and every worker folds the announcements of the others into
what its own sockets are told.
"""

import asyncio
import logging
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from itertools import chain, islice
from typing import Annotated, Literal, Protocol
from uuid import UUID

from pydantic import BaseModel, Field, TypeAdapter, ValidationError

from app.api.schemas import (
    CursorOut,
    CursorsMessage,
    KitchenPresenceMessage,
    NoteFallenMessage,
    NoteHiddenMessage,
    NoteOut,
    NotePinnedMessage,
    NoteStampsMessage,
    NoteWithdrawnMessage,
    PresenceMessage,
    StampOut,
    VisitorsMessage,
)
from app.domain.entities import DayVisitors
from app.domain.events import (
    DomainEvent,
    NoteFallen,
    NoteHidden,
    NotePinned,
    NoteStamps,
    NoteWithdrawn,
    VisitorsCounted,
)
from app.domain.ports import LiveSignals

logger = logging.getLogger(__name__)

# Close codes a client can act on (4xxx are ours).
CLOSE_UNSUPPORTED_DATA = 1003  # a binary frame
CLOSE_TOO_BIG = 1009  # a frame over MAX_FRAME_BYTES
CLOSE_RESTART = 1012  # the worker lost its listener: events may be missing, reload the fridge
CLOSE_TRY_LATER = 1013  # the client reads slower than events arrive
CLOSE_BAD_MESSAGE = 4400
CLOSE_ORIGIN = 4403
CLOSE_FRIDGE_NOT_FOUND = 4404

MAX_FRAME_BYTES = 1024
OUTBOX_SIZE = 256  # messages waiting for one slow socket before it is dropped
CURSOR_DECIMALS = 4
CURSORS_PER_NOTIFY = 100  # <= 62 bytes each once rounded: far below the 8000-byte NOTIFY limit
PRESENCE_MEMBERS_LIMIT = 400  # 19 bytes per ID, leaving room for the rest of a NOTIFY
ConnectionId = Annotated[str, Field(pattern=r"^[0-9a-f]{16}$")]


@dataclass(frozen=True)
class RealtimeTimings:
    heartbeat_interval: float = 5.0  # how often a worker repeats its socket counts
    presence_ttl: float = 15.0  # how long a worker's count lives without a heartbeat
    cursor_batch_interval: float = 0.1  # window in which a worker batches its cursors
    cursor_min_interval: float = 1 / 15  # at most 15 cursor updates per second per socket


class CursorThrottle:
    """Lets one update through per `min_interval`; the rest are dropped, not delayed."""

    def __init__(self, min_interval: float) -> None:
        self._min_interval = min_interval
        self._last: float | None = None

    def allow(self, now: float) -> bool:
        if self._last is not None and now - self._last < self._min_interval:
            return False
        self._last = now
        return True


class SocketLike(Protocol):
    async def send_text(self, data: str) -> None: ...

    async def close(self, code: int = 1000) -> None: ...


class Connection:
    """One open socket. Messages queue in a bounded outbox drained by a writer task, so a client
    that stops reading can never hold up the fan-out to everyone else."""

    def __init__(
        self,
        websocket: SocketLike,
        fridge_id: UUID,
        throttle: CursorThrottle,
        max_queue: int = OUTBOX_SIZE,
        *,
        kitchen: bool = False,
    ) -> None:
        self.id = secrets.token_hex(8)  # random per connection: never derived from the visitor
        self.fridge_id = fridge_id
        self.throttle = throttle
        self.kitchen = kitchen
        self._websocket = websocket
        self._outbox: asyncio.Queue[str | int] = asyncio.Queue(max_queue)  # int: close code
        self._writer: asyncio.Task[None] | None = None
        self._closer: asyncio.Task[None] | None = None
        self._dropped = False
        # The newest (day, count) this socket was told; older or equal ones are never sent again.
        self.visitors_seen: int | None = None

    def start(self) -> None:
        self._writer = asyncio.create_task(self._write())

    async def stop(self) -> None:
        for task in (self._writer, self._closer):
            if task is not None:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

    def push(self, message: str) -> None:
        if self._dropped:
            return
        try:
            self._outbox.put_nowait(message)
        except asyncio.QueueFull:
            # It cannot keep up. Waiting would grow memory without bound, and sending it a gap
            # without telling it would leave it wrong: close it so it reconnects and reloads.
            self._drop(CLOSE_TRY_LATER)

    def close_soon(self, code: int) -> None:
        """Close after the messages already queued."""
        try:
            self._outbox.put_nowait(code)
        except asyncio.QueueFull:
            self._drop(code)

    def _drop(self, code: int) -> None:
        self._dropped = True
        if self._writer is not None:
            self._writer.cancel()  # it may be stuck inside a send that never completes
        self._closer = asyncio.create_task(self._close(code))

    async def close(self, code: int) -> None:
        self._dropped = True
        await self._close(code)

    async def _close(self, code: int) -> None:
        try:
            await self._websocket.close(code)
        except Exception:
            logger.debug("socket %s was already closed", self.id, exc_info=True)

    async def _write(self) -> None:
        try:
            while True:
                item = await self._outbox.get()
                if isinstance(item, int):
                    await self._close(item)
                    return
                await self._websocket.send_text(item)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.debug("socket %s went away while sending", self.id, exc_info=True)


class _PresenceSignal(BaseModel):
    type: Literal["presence"]
    worker: str
    fridge_id: UUID
    count: int = Field(ge=0)
    members: list[ConnectionId] = Field(default_factory=list, max_length=PRESENCE_MEMBERS_LIMIT)


class _SyncSignal(BaseModel):
    type: Literal["presence.sync"]
    worker: str


class _CursorsSignal(BaseModel):
    type: Literal["cursors"]
    fridge_id: UUID
    cursors: list[CursorOut]


_Signal = TypeAdapter(
    Annotated[_PresenceSignal | _SyncSignal | _CursorsSignal, Field(discriminator="type")]
)


@dataclass(frozen=True)
class _RemotePresence:
    count: int
    members: list[str]
    heard: float


class FridgeHub:
    def __init__(
        self,
        signals: LiveSignals,
        timings: RealtimeTimings,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._signals = signals
        self._timings = timings
        self._clock = clock
        self._worker_id = secrets.token_hex(8)
        self._connections: dict[UUID, dict[str, Connection]] = {}
        # What the other workers last told us: fridge -> worker -> open sockets.
        self._remote: dict[UUID, dict[str, _RemotePresence]] = {}
        # The largest lifetime visit count this worker heard of for each fridge.
        self._visitors: dict[UUID, tuple[date, int]] = {}
        self._pushed: dict[UUID, tuple[int, tuple[str, ...]]] = {}  # last presence sent
        self._pending: dict[UUID, dict[str, tuple[float, float]]] = {}  # cursors not yet sent
        self._batch: asyncio.Task[None] | None = None
        self._heartbeat: asyncio.Task[None] | None = None
        self._departures: set[asyncio.Task[None]] = set()

    async def start(self) -> None:
        self._heartbeat = asyncio.create_task(self._beat(), name="presence-heartbeat")

    async def stop(self) -> None:
        tasks = [self._heartbeat, self._batch, *self._departures]
        for task in tasks:
            if task is not None:
                task.cancel()
        await asyncio.gather(*(t for t in tasks if t is not None), return_exceptions=True)

    # -- sockets ------------------------------------------------------------------------------

    async def join(
        self,
        fridge_id: UUID,
        websocket: SocketLike,
        visitors: DayVisitors | None = None,
        *,
        kitchen: bool = False,
    ) -> Connection:
        connection = Connection(
            websocket, fridge_id, CursorThrottle(self._timings.cursor_min_interval), kitchen=kitchen
        )
        self._connections.setdefault(fridge_id, {})[connection.id] = connection
        connection.start()
        self._refresh_presence(fridge_id, force=True)
        # Right after presence, with no await in between. A visit another worker announced after
        # `visitors` was read but before this socket joined is not lost: this worker kept it.
        if visitors is not None:
            self._note_visitors(fridge_id, visitors.date, visitors.count)
        if fridge_id in self._visitors:
            self._send_visitors(connection, *self._visitors[fridge_id])
        await self._announce(fridge_id)
        return connection

    async def leave(self, connection: Connection) -> None:
        fridge_id = connection.fridge_id
        sockets = self._connections.get(fridge_id)
        if sockets is None or sockets.pop(connection.id, None) is None:
            return  # already gone
        self._pending.get(fridge_id, {}).pop(connection.id, None)
        if sockets:
            self._refresh_presence(fridge_id)
        else:
            del self._connections[fridge_id]
            self._pushed.pop(fridge_id, None)
        # The new count must reach the other workers even if this request is cancelled right now
        # (the server shutting down), or they would keep counting a socket that is gone.
        departure = asyncio.create_task(self._announce(fridge_id))
        self._departures.add(departure)
        departure.add_done_callback(self._departures.discard)
        await connection.stop()
        await asyncio.shield(departure)

    def move_cursor(self, connection: Connection, x: float, y: float) -> None:
        if not connection.throttle.allow(self._clock()):
            return
        # 4 decimals are finer than a pixel; rounding also bounds the size of a NOTIFY batch,
        # which a float such as 1.2345678901234567e-100 would otherwise push past 8000 bytes.
        self._pending.setdefault(connection.fridge_id, {})[connection.id] = (
            round(x, CURSOR_DECIMALS),
            round(y, CURSOR_DECIMALS),
        )
        if self._batch is None:
            self._batch = asyncio.create_task(self._send_batch(), name="cursor-batch")

    # -- from the in-process bus and from the other workers -----------------------------------

    async def on_event(self, event: DomainEvent) -> None:
        match event:
            case VisitorsCounted():
                self._note_visitors(event.fridge_id, event.day, event.count)
                for connection in list(self._connections.get(event.fridge_id, {}).values()):
                    self._send_visitors(connection, event.day, event.count)
                return
            case NotePinned(note=note):
                fridge_id = note.fridge_id
                message = NotePinnedMessage(note=NoteOut.from_note(note)).model_dump_json()
            case NoteFallen():
                fridge_id = event.fridge_id
                message = NoteFallenMessage(
                    id=event.note_id, fell_at=event.fell_at, reason=event.reason
                ).model_dump_json()
            case NoteHidden():
                fridge_id = event.fridge_id
                message = NoteHiddenMessage(id=event.note_id).model_dump_json()
            case NoteWithdrawn():
                fridge_id = event.fridge_id
                message = NoteWithdrawnMessage(id=event.note_id).model_dump_json()
            case NoteStamps():
                fridge_id = event.fridge_id
                message = NoteStampsMessage(
                    id=event.note_id, stamps=[StampOut.from_stamp(s) for s in event.stamps]
                ).model_dump_json()
        self._fan_out(fridge_id, message)

    def _note_visitors(self, fridge_id: UUID, day: date, count: int) -> None:
        latest = self._visitors.get(fridge_id)
        if latest is None or count > latest[1]:
            self._visitors[fridge_id] = (day, count)

    @staticmethod
    def _send_visitors(connection: Connection, day: date, count: int) -> None:
        if connection.visitors_seen is not None and count <= connection.visitors_seen:
            return  # nothing new for this socket
        connection.visitors_seen = count
        connection.push(VisitorsMessage(date=day, count=count).model_dump_json())

    async def handle_signal(self, payload: str) -> None:
        try:
            signal = _Signal.validate_json(payload)
        except ValidationError:
            logger.warning("ignoring a malformed live signal: %.200s", payload)
            return
        match signal:
            case _PresenceSignal() if signal.worker != self._worker_id:
                self._remember(signal)
            case _SyncSignal() if signal.worker != self._worker_id:
                for fridge_id in list(self._connections):
                    await self._announce(fridge_id)
            case _CursorsSignal():
                self._deliver_cursors(signal)

    async def request_sync(self) -> None:
        """Ask the other workers for their counts: a starting worker should not wait for the next
        heartbeat to know how many people are already in the kitchen."""
        await self._send({"type": "presence.sync", "worker": self._worker_id})

    async def listener_lost(self) -> None:
        """Events (and presence changes) may have been missed: sockets must reconnect and reload."""
        for sockets in self._connections.values():
            for connection in sockets.values():
                connection.close_soon(CLOSE_RESTART)

    # -- presence -----------------------------------------------------------------------------

    def _remember(self, signal: _PresenceSignal) -> None:
        if signal.count > 0:
            self._remote.setdefault(signal.fridge_id, {})[signal.worker] = _RemotePresence(
                signal.count, signal.members, self._clock()
            )
        else:
            self._remote.get(signal.fridge_id, {}).pop(signal.worker, None)
        self._refresh_presence(signal.fridge_id)

    def _refresh_presence(self, fridge_id: UUID, *, force: bool = False) -> None:
        sockets = self._connections.get(fridge_id)
        if not sockets:
            return
        now = self._clock()
        remote = [
            presence
            for presence in self._remote.get(fridge_id, {}).values()
            if now - presence.heard <= self._timings.presence_ttl
        ]
        count = len(sockets) + sum(presence.count for presence in remote)
        ids = chain(sockets, chain.from_iterable(presence.members for presence in remote))
        snapshot = (count, tuple(islice(ids, PRESENCE_MEMBERS_LIMIT)))
        previous = self._pushed.get(fridge_id)
        if not force and snapshot == previous:
            return
        self._pushed[fridge_id] = snapshot
        count_message = (
            PresenceMessage(count=count).model_dump_json()
            if force or previous is None or count != previous[0]
            else None
        )
        members = list(snapshot[1])
        for connection in sockets.values():
            if connection.kitchen:
                connection.push(
                    KitchenPresenceMessage(
                        count=count, members=members, you=connection.id
                    ).model_dump_json()
                )
            elif count_message is not None:
                connection.push(count_message)

    async def _announce(self, fridge_id: UUID) -> None:
        sockets = self._connections.get(fridge_id, {})
        await self._send(
            {
                "type": "presence",
                "worker": self._worker_id,
                "fridge_id": str(fridge_id),
                "count": len(sockets),
                "members": list(islice(sockets, PRESENCE_MEMBERS_LIMIT)),
            }
        )

    async def _beat(self) -> None:
        while True:
            await asyncio.sleep(self._timings.heartbeat_interval)
            try:
                for fridge_id in list(self._connections):
                    await self._announce(fridge_id)
                self._expire_remote()
            except Exception:
                logger.exception("presence heartbeat failed")

    def _expire_remote(self) -> None:
        now = self._clock()
        for fridge_id, workers in list(self._remote.items()):
            for worker, presence in list(workers.items()):
                if now - presence.heard > self._timings.presence_ttl:
                    del workers[worker]  # that worker stopped talking: it crashed or is gone
            if not workers:
                del self._remote[fridge_id]
            self._refresh_presence(fridge_id)

    # -- cursors ------------------------------------------------------------------------------

    async def _send_batch(self) -> None:
        await asyncio.sleep(self._timings.cursor_batch_interval)
        pending, self._pending = self._pending, {}
        self._batch = None  # a cursor that moves from now on opens the next window
        for fridge_id, positions in pending.items():
            cursors = [{"id": id_, "x": x, "y": y} for id_, (x, y) in positions.items()]
            for start in range(0, len(cursors), CURSORS_PER_NOTIFY):
                await self._send(
                    {
                        "type": "cursors",
                        "fridge_id": str(fridge_id),
                        "cursors": cursors[start : start + CURSORS_PER_NOTIFY],
                    }
                )

    def _deliver_cursors(self, signal: _CursorsSignal) -> None:
        for connection in list(self._connections.get(signal.fridge_id, {}).values()):
            others = [cursor for cursor in signal.cursors if cursor.id != connection.id]
            if others:
                connection.push(CursorsMessage(cursors=others).model_dump_json())

    # -- plumbing -----------------------------------------------------------------------------

    def _fan_out(self, fridge_id: UUID, message: str) -> None:
        for connection in list(self._connections.get(fridge_id, {}).values()):
            connection.push(message)

    async def _send(self, signal: dict[str, object]) -> None:
        try:
            await self._signals.broadcast(signal)
        except Exception:
            logger.exception("could not broadcast a %s signal", signal["type"])
