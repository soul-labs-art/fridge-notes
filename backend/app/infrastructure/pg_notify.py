"""PostgreSQL LISTEN/NOTIFY as the bus between uvicorn workers.

Two channels. `fridge_events` carries domain events: they are NOTIFYed inside the transaction
that made the change, so PostgreSQL delivers them only on commit, in commit order, and never for
rolled-back work. `fridge_live` carries what is never stored (presence, ghost cursors).

A NOTIFY payload is limited to 8000 bytes, so events travel compact (type and ids); each worker
loads the full note itself when it receives `note.pinned`.
"""

import json
import logging
from collections.abc import Mapping
from datetime import date, datetime
from typing import Any, assert_never
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.domain.entities import PUBLIC_STATUSES, Stamp
from app.domain.events import (
    DomainEvent,
    NoteFallen,
    NoteHidden,
    NotePinned,
    NoteStamps,
    NoteWithdrawn,
    VisitorsCounted,
)
from app.domain.ports import EventBus, UnitOfWorkFactory

logger = logging.getLogger(__name__)

EVENTS_CHANNEL = "fridge_events"
LIVE_CHANNEL = "fridge_live"

_NOTIFY = text("SELECT pg_notify(:channel, :payload)")


def _compact(wire: Mapping[str, Any]) -> str:
    return json.dumps(wire, separators=(",", ":"))


def encode_event(event: DomainEvent) -> str:
    wire: Mapping[str, Any]
    match event:
        case NotePinned(note=note):
            wire = {
                "type": "note.pinned",
                "fridge_id": str(note.fridge_id),
                "note_id": str(note.id),
            }
        case NoteFallen():
            wire = {
                "type": "note.fallen",
                "fridge_id": str(event.fridge_id),
                "note_id": str(event.note_id),
                "fell_at": event.fell_at.isoformat(),
                "reason": event.reason,
            }
        case NoteHidden():
            wire = {
                "type": "note.hidden",
                "fridge_id": str(event.fridge_id),
                "note_id": str(event.note_id),
            }
        case NoteWithdrawn():
            wire = {
                "type": "note.withdrawn",
                "fridge_id": str(event.fridge_id),
                "note_id": str(event.note_id),
            }
        case NoteStamps():
            wire = {
                "type": "note.stamps",
                "fridge_id": str(event.fridge_id),
                "note_id": str(event.note_id),
                "stamps": [{"stamp": s.stamp, "x": s.x, "y": s.y} for s in event.stamps],
            }
        case VisitorsCounted():
            wire = {
                "type": "visitors",
                "fridge_id": str(event.fridge_id),
                "date": event.day.isoformat(),
                "count": event.count,
            }
        case _:
            assert_never(event)
    return _compact(wire)


class PgEventBus:
    """The event bus of one transaction: NOTIFY on its session, delivered when it commits."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def publish(self, event: DomainEvent) -> None:
        await self._session.execute(
            _NOTIFY, {"channel": EVENTS_CHANNEL, "payload": encode_event(event)}
        )


class PgEventReceiver:
    """Turns the notifications of `fridge_events` back into domain events for this worker."""

    def __init__(self, uow_factory: UnitOfWorkFactory, local: EventBus) -> None:
        self._uow_factory = uow_factory
        self._local = local

    async def handle(self, payload: str) -> None:
        try:
            event = await self._decode(json.loads(payload))
        except (ValueError, KeyError, TypeError):
            logger.warning("ignoring a malformed event notification: %.200s", payload)
            return
        if event is not None:
            await self._local.publish(event)

    async def _decode(self, wire: Mapping[str, Any]) -> DomainEvent | None:
        kind = wire["type"]
        if kind == "note.pinned":
            # Loaded once per worker, here, before it fans out to the sockets of the fridge.
            note_id = UUID(wire["note_id"])
            async with self._uow_factory() as uow:
                note = await uow.notes.get(note_id)
            if note is None:
                logger.warning("note %s was announced as pinned but is not stored", note_id)
                return None
            if note.status not in PUBLIC_STATUSES:
                # Hidden by moderation before this worker read it: nobody is told it was pinned.
                # A note that fell meanwhile is still announced; its `note.fallen` follows in order.
                return None
            return NotePinned(note)
        if kind == "note.fallen":
            return NoteFallen(
                note_id=UUID(wire["note_id"]),
                fridge_id=UUID(wire["fridge_id"]),
                fell_at=datetime.fromisoformat(wire["fell_at"]),
            )
        if kind == "note.hidden":
            return NoteHidden(note_id=UUID(wire["note_id"]), fridge_id=UUID(wire["fridge_id"]))
        if kind == "note.withdrawn":
            return NoteWithdrawn(note_id=UUID(wire["note_id"]), fridge_id=UUID(wire["fridge_id"]))
        if kind == "note.stamps":
            return NoteStamps(
                note_id=UUID(wire["note_id"]),
                fridge_id=UUID(wire["fridge_id"]),
                stamps=tuple(Stamp(s["stamp"], s["x"], s["y"]) for s in wire["stamps"]),
            )
        if kind == "visitors":
            return VisitorsCounted(
                fridge_id=UUID(wire["fridge_id"]),
                day=date.fromisoformat(wire["date"]),
                count=int(wire["count"]),
            )
        raise ValueError(f"unknown event type {kind!r}")


class PgLiveSignals:
    """Presence and cursor signals: one NOTIFY each, outside any domain transaction."""

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def broadcast(self, signal: Mapping[str, Any]) -> None:
        async with self._engine.begin() as connection:
            await connection.execute(
                _NOTIFY, {"channel": LIVE_CHANNEL, "payload": _compact(signal)}
            )
