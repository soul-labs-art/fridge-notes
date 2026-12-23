import re
from collections import deque

from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.errors import error_response

MAX_NOTE_BODY_BYTES = 64 * 1024
_PIN_PATH = re.compile(r"^/api/fridges/[^/]+/notes$")


class PinBodyLimitMiddleware:
    """Answers 413 `payload_too_large` to a POST of notes whose body exceeds 64 KiB, before any
    of it is parsed. The body is read here, at most the limit plus one chunk, and replayed to the
    app, so a missing or lying Content-Length cannot get past it."""

    def __init__(self, app: ASGIApp, max_bytes: int = MAX_NOTE_BODY_BYTES) -> None:
        self.app = app
        self._max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] != "http"
            or scope["method"] != "POST"
            or not _PIN_PATH.match(scope["path"])
        ):
            await self.app(scope, receive, send)
            return
        declared = Headers(scope=scope).get("content-length")
        if declared is not None and declared.isdigit() and int(declared) > self._max_bytes:
            await self._refuse(scope, receive, send)
            return
        chunks: list[bytes] = []
        size = 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body = message.get("body", b"")
            size += len(body)
            if size > self._max_bytes:
                await self._refuse(scope, receive, send)
                return
            chunks.append(body)
            if not message.get("more_body", False):
                break
        replay: deque[Message] = deque(
            [{"type": "http.request", "body": b"".join(chunks), "more_body": False}]
        )

        async def replayed() -> Message:
            return replay.popleft() if replay else await receive()

        await self.app(scope, replayed, send)

    @staticmethod
    async def _refuse(scope: Scope, receive: Receive, send: Send) -> None:
        await error_response(413, "payload_too_large")(scope, receive, send)
