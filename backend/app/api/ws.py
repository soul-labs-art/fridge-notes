from collections.abc import Sequence
from typing import Annotated
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import APIRouter, Depends, WebSocket
from pydantic import ValidationError

from app.api import dependencies
from app.api.realtime import (
    CLOSE_BAD_MESSAGE,
    CLOSE_FRIDGE_NOT_FOUND,
    CLOSE_ORIGIN,
    CLOSE_TOO_BIG,
    CLOSE_UNSUPPORTED_DATA,
    MAX_FRAME_BYTES,
    Connection,
    FridgeHub,
)
from app.api.schemas import CursorIn
from app.application.count_visit import CountVisit, CountVisitCommand
from app.application.get_fridge import GetFridge
from app.domain.errors import FridgeNotFoundError

router = APIRouter(tags=["realtime"])


def origin_allowed(origin: str | None, host: str | None, allowed: Sequence[str]) -> bool:
    """Browsers always send Origin on a WebSocket handshake. It must be one the CORS setting
    allows, or the page's own origin (the Vite dev proxy and a same-origin deployment); a client
    without an Origin is no browser page, so there is no page to protect from."""
    if origin is None or "*" in allowed or origin in allowed:
        return True
    return host is not None and urlsplit(origin).netloc.lower() == host.lower()


async def _serve(websocket: WebSocket, connection: Connection, hub: FridgeHub) -> None:
    """Read until the client leaves. Whatever it sends, only its own socket can be affected."""
    while True:
        message = await websocket.receive()
        if message["type"] == "websocket.disconnect":
            return
        frame = message.get("text")
        if frame is None:
            await connection.close(CLOSE_UNSUPPORTED_DATA)
            return
        if len(frame.encode()) > MAX_FRAME_BYTES:
            await connection.close(CLOSE_TOO_BIG)
            return
        try:
            cursor = CursorIn.model_validate_json(frame)
        except ValidationError:
            await connection.close(CLOSE_BAD_MESSAGE)
            return
        hub.move_cursor(connection, cursor.x, cursor.y)


@router.websocket("/ws/fridges/{slug}")
async def fridge_socket(
    websocket: WebSocket,
    slug: str,
    hub: Annotated[FridgeHub, Depends(dependencies.hub)],
    use_case: Annotated[GetFridge, Depends(dependencies.get_fridge)],
    count_visit: Annotated[CountVisit, Depends(dependencies.count_visit)],
    client_ip: Annotated[str, Depends(dependencies.visitor_ip)],
    allowed_origins: Annotated[list[str], Depends(dependencies.allowed_origins)],
) -> None:
    if not origin_allowed(
        websocket.headers.get("origin"), websocket.headers.get("host"), allowed_origins
    ):
        await websocket.close(CLOSE_ORIGIN)  # before accepting: the handshake is answered 403
        return
    await websocket.accept()
    try:
        summary = await use_case.execute(dependencies.valid_slug(slug))
    except FridgeNotFoundError:
        # Accepted first so that a browser can read the code (a refused handshake hides it).
        await websocket.close(CLOSE_FRIDGE_NOT_FOUND)
        return
    # A browser ID is for visit statistics only. Abuse controls still use the trusted IP.
    visitor = client_ip
    try:
        browser_id = UUID(websocket.query_params.get("visitor", ""))
        if browser_id.version == 4:
            visitor = f"browser:{browser_id}"
    except ValueError:
        pass
    visitors = await count_visit.execute(CountVisitCommand(summary.fridge.id, visitor))
    connection = await hub.join(
        summary.fridge.id, websocket, visitors, kitchen=websocket.query_params.get("kitchen") == "1"
    )
    try:
        await _serve(websocket, connection, hub)
    finally:
        await hub.leave(connection)
