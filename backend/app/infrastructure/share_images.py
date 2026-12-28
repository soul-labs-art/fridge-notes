import asyncio
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from http.client import HTTPException
from time import monotonic
from urllib.parse import parse_qs
from urllib.request import Request, urlopen
from uuid import UUID

from app.domain.entities import Stamp
from app.domain.errors import RateLimitedError

MAX_IMAGE = 8_000_000
MAX_CACHED_IMAGES = 16
# A story PNG is about 1.1 MB: all 16 fit at normal sizes, only unusually big images hit this.
MAX_CACHED_BYTES = 24_000_000
PNG = b"\x89PNG\r\n\x1a\n"
JPEG = b"\xff\xd8\xff"
# What a card draws that can change without the notes changing: the stamps each note shows.
CardContents = tuple[tuple[UUID, tuple[Stamp, ...]], ...]


class RendererUnavailable(Exception):
    pass


class ShareImages:
    """Small bounded cache and admission limits for the optional renderer."""

    def __init__(self, renderer_url: str) -> None:
        self._renderer_url = renderer_url.rstrip("/")
        self._cache: OrderedDict[str, tuple[CardContents, bytes, float]] = OrderedDict()
        self._visitors: OrderedDict[bytes, tuple[float, int]] = OrderedDict()
        self._rendering = asyncio.Semaphore(2)

    def invalidate(self, note_id: UUID) -> None:
        for key, (notes, _, _) in list(self._cache.items()):
            if any(item_id == note_id for item_id, _ in notes):
                del self._cache[key]

    async def image(
        self,
        path: str,
        visitor: bytes,
        read_contents: Callable[[], Awaitable[CardContents]],
        max_age: float = float("inf"),
        key: str | None = None,
    ) -> bytes:
        key = path if key is None else key
        cutoff = monotonic()
        end, count = self._visitors.pop(visitor, (cutoff + 60, 0))
        if end <= cutoff:
            end, count = cutoff + 60, 0
        self._visitors[visitor] = (end, count + 1)
        if len(self._visitors) > 4096:
            self._visitors.popitem(last=False)
        if count >= 20:
            raise RateLimitedError(max(1, int(end - cutoff) + 1))

        contents = await read_contents()
        cached = self._cache.pop(key, None)
        if cached is not None and cached[0] == contents and monotonic() < cached[2]:
            self._cache[key] = cached
            return cached[1]
        if not self._renderer_url:
            raise RendererUnavailable
        if self._rendering.locked():
            raise RateLimitedError(2)
        async with self._rendering:
            png = await asyncio.to_thread(self._render, path)
        if await read_contents() != contents:
            raise RendererUnavailable
        self._cache[key] = (contents, png, cutoff + max_age)
        cached_bytes = sum(len(item[1]) for item in self._cache.values())
        while len(self._cache) > MAX_CACHED_IMAGES or cached_bytes > MAX_CACHED_BYTES:
            _, (_, evicted, _) = self._cache.popitem(last=False)
            cached_bytes -= len(evicted)
        return png

    def _render(self, path: str) -> bytes:
        jpeg = parse_qs(path).get("type") == ["jpeg"]
        request = Request(
            self._renderer_url + "/image?" + path,
            headers={"Accept": "image/jpeg" if jpeg else "image/png"},
        )
        try:
            with urlopen(request, timeout=25) as response:
                png = bytes(response.read(MAX_IMAGE + 1))
        except (OSError, HTTPException) as error:
            raise RendererUnavailable from error
        if len(png) > MAX_IMAGE or not png.startswith(JPEG if jpeg else PNG):
            raise RendererUnavailable
        return png
