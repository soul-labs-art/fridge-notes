import asyncio
import logging
import time
from collections.abc import Awaitable, Callable, Mapping
from typing import Any

import asyncpg  # type: ignore[import-untyped]
from sqlalchemy.engine import make_url

logger = logging.getLogger(__name__)

APPLICATION_NAME = "fridge-notes-listener"

Handler = Callable[[str], Awaitable[None]]
Hook = Callable[[], Awaitable[None]]


def asyncpg_dsn(database_url: str) -> str:
    """The SQLAlchemy URL (`postgresql+asyncpg://…`) as a plain DSN for asyncpg."""
    return make_url(database_url).set(drivername="postgresql").render_as_string(hide_password=False)


class PgNotificationListener:
    """One dedicated connection per worker that LISTENs and hands notifications to handlers.

    Notifications are queued by the connection callback and handled one at a time, in arrival
    order, so a handler that has to await (loading a note) cannot let a later event overtake an
    earlier one. A dropped connection is replaced with exponential backoff and every failure is
    logged; the listener itself never stops until `stop()`.
    """

    def __init__(
        self,
        dsn: str,
        handlers: Mapping[str, Handler],
        *,
        on_connected: Hook | None = None,
        on_lost: Hook | None = None,
        min_backoff: float = 0.5,
        max_backoff: float = 10.0,
        probe_interval: float = 15.0,
    ) -> None:
        self._dsn = dsn
        self._handlers = dict(handlers)
        self._on_connected = on_connected
        self._on_lost = on_lost
        self._min_backoff = min_backoff
        self._max_backoff = max_backoff
        self._probe_interval = probe_interval
        self._queue: asyncio.Queue[tuple[str, str]] = asyncio.Queue()
        self._connected = asyncio.Event()
        self._tasks: list[asyncio.Task[None]] = []

    async def start(self) -> None:
        self._tasks = [
            asyncio.create_task(self._supervise(), name="pg-listener"),
            asyncio.create_task(self._dispatch(), name="pg-listener-dispatch"),
        ]

    async def stop(self) -> None:
        for task in self._tasks:
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks = []

    async def wait_connected(self) -> None:
        await self._connected.wait()

    def _enqueue(self, connection: Any, pid: int, channel: str, payload: str) -> None:
        self._queue.put_nowait((channel, payload))

    async def _dispatch(self) -> None:
        while True:
            channel, payload = await self._queue.get()
            try:
                await self._handlers[channel](payload)
            except Exception:
                logger.exception("handler of channel %s failed", channel)

    async def _supervise(self) -> None:
        backoff = self._min_backoff
        while True:
            started = time.monotonic()
            try:
                await self._listen_until_lost()
                logger.warning("the listener connection was lost")
            except Exception:
                logger.exception("the listener connection failed")
            self._connected.clear()
            await self._call(self._on_lost, "on_lost")
            if time.monotonic() - started > 10:
                backoff = self._min_backoff  # it had been healthy: start the backoff over
            logger.info("reconnecting the listener in %.1f s", backoff)
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, self._max_backoff)

    async def _listen_until_lost(self) -> None:
        connection = await asyncpg.connect(
            self._dsn, server_settings={"application_name": APPLICATION_NAME}, timeout=10
        )
        closed = asyncio.Event()
        connection.add_termination_listener(lambda _connection: closed.set())
        try:
            for channel in self._handlers:
                await connection.add_listener(channel, self._enqueue)
            self._connected.set()
            logger.info("listening on %s", ", ".join(self._handlers))
            await self._call(self._on_connected, "on_connected")
            while not closed.is_set():
                try:
                    await asyncio.wait_for(closed.wait(), self._probe_interval)
                except TimeoutError:
                    # A connection that died silently (no FIN) only shows when it is used.
                    await asyncio.wait_for(connection.execute("SELECT 1"), 5)
        finally:
            try:
                await asyncio.wait_for(connection.close(), 5)
            except Exception:
                connection.terminate()

    async def _call(self, hook: Hook | None, name: str) -> None:
        if hook is None:
            return
        try:
            await hook()
        except Exception:
            logger.exception("listener hook %s failed", name)
