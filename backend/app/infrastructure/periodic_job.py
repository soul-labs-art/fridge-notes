import asyncio
import logging
from collections.abc import Awaitable, Callable

logger = logging.getLogger(__name__)


class PeriodicJob:
    """Runs `action` right away and then every `interval` seconds until stopped.

    A failing run is logged and tried again at the next interval: a job never takes the app down.
    """

    def __init__(self, name: str, action: Callable[[], Awaitable[object]], interval: float) -> None:
        self._name = name
        self._action = action
        self._interval = interval
        self._task: asyncio.Task[None] | None = None

    async def start(self) -> None:
        self._task = asyncio.create_task(self._run(), name=self._name)

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None

    async def _run(self) -> None:
        while True:
            try:
                await self._action()
            except Exception:
                logger.exception("%s failed; trying again in %s s", self._name, self._interval)
            await asyncio.sleep(self._interval)
