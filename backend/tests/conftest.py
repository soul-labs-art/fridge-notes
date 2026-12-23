import asyncio
import itertools
import os
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from contextlib import AsyncExitStack, ExitStack
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine
from sqlalchemy.pool import NullPool
from starlette.testclient import TestClient

from app.api.realtime import RealtimeTimings
from app.config import Settings
from app.domain.events import NoteHidden
from app.main import create_app


@dataclass(frozen=True)
class FridgeFixture:
    id: UUID
    slug: str
    capacity: int
    note_ttl: timedelta


Clock = Callable[[], datetime]
MakeFridge = Callable[..., Awaitable[FridgeFixture]]
BuildClient = Callable[..., Awaitable[AsyncClient]]

IP_HASH_SECRET = "a-long-enough-secret-value"


@pytest.fixture
def database_url() -> str:
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL must point to an already migrated disposable PostgreSQL DB")
    return url


@pytest.fixture
async def engine(database_url: str) -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(database_url)
    try:
        yield engine
    finally:
        await engine.dispose()


def make_settings(database_url: str, **overrides: Any) -> Settings:
    # No proxy is trusted unless a test says so, whatever TRUSTED_PROXY_HOPS the environment sets
    # (docker-compose.yml sets 1 for the dev proxy).
    settings = {"trusted_proxy_hops": 0} | overrides
    return Settings(database_url=database_url, ip_hash_secret=IP_HASH_SECRET, **settings)


@pytest.fixture
async def app(database_url: str) -> AsyncIterator[FastAPI]:
    # One proxy hop is trusted, so `client` can give every request its own visitor (see below).
    app = create_app(make_settings(database_url, trusted_proxy_hops=1))
    async with app.router.lifespan_context(app):
        yield app


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    """Every request comes from a fresh visitor unless the test sets X-Forwarded-For itself.

    Without this, the per-visitor rate limits would turn any test that pins several notes into a
    429. Tests of the limits themselves pass their own X-Forwarded-For.
    """
    visitors = itertools.count(1)

    async def new_visitor(request: httpx.Request) -> None:
        if "x-forwarded-for" not in request.headers:
            n = next(visitors)
            request.headers["x-forwarded-for"] = f"10.{n >> 16 & 255}.{n >> 8 & 255}.{n & 255}"

    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
        event_hooks={"request": [new_visitor]},
    ) as client:
        yield client


@pytest.fixture
async def build_client(database_url: str) -> AsyncIterator[BuildClient]:
    """Start another app with its own settings, reached from the given socket peer."""
    async with AsyncExitStack() as stack:

        async def build(
            peer: str = "127.0.0.1", clock: Clock | None = None, **settings: Any
        ) -> AsyncClient:
            app = create_app(make_settings(database_url, **settings), clock=clock)
            await stack.enter_async_context(app.router.lifespan_context(app))
            transport = ASGITransport(app=app, client=(peer, 50000))
            return await stack.enter_async_context(
                AsyncClient(transport=transport, base_url="http://test")
            )

        yield build


async def insert_fridge(engine: AsyncEngine, capacity: int, note_ttl: timedelta) -> FridgeFixture:
    fridge = FridgeFixture(uuid4(), f"test-{uuid4().hex[:12]}", capacity, note_ttl)
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO fridges (id, slug, name, capacity, note_ttl, created_at) "
                "VALUES (:id, :slug, 'Test fridge', :capacity, :ttl, :now)"
            ),
            {
                "id": fridge.id,
                "slug": fridge.slug,
                "capacity": capacity,
                "ttl": note_ttl,
                "now": datetime.now(UTC),
            },
        )
    return fridge


async def delete_fridges(engine: AsyncEngine, fridge_ids: list[UUID]) -> None:
    async with engine.begin() as conn:
        for fridge_id in fridge_ids:
            for table in ("fridge_visits", "fridge_visitor_totals"):
                await conn.execute(
                    text(f"DELETE FROM {table} WHERE fridge_id = :id"), {"id": fridge_id}
                )
            await conn.execute(
                text(
                    "DELETE FROM note_reports WHERE note_id IN "
                    "(SELECT id FROM notes WHERE fridge_id = :id)"
                ),
                {"id": fridge_id},
            )
            await conn.execute(text("DELETE FROM notes WHERE fridge_id = :id"), {"id": fridge_id})
            await conn.execute(text("DELETE FROM fridges WHERE id = :id"), {"id": fridge_id})


@pytest.fixture
async def make_fridge(engine: AsyncEngine) -> AsyncIterator[MakeFridge]:
    """Create throwaway fridges so tests never touch the seeded global fridge."""
    created: list[UUID] = []

    async def make(capacity: int = 150, note_ttl: timedelta = timedelta(days=7)) -> FridgeFixture:
        fridge = await insert_fridge(engine, capacity, note_ttl)
        created.append(fridge.id)
        return fridge

    try:
        yield make
    finally:
        await delete_fridges(engine, created)


class EventLog(list[Any]):
    """The domain events the app delivered, in order.

    Events travel through PostgreSQL (LISTEN/NOTIFY) after the commit, so they land a moment after
    the HTTP response: call `settle()` before asserting on what was or was not announced.
    """

    def __init__(self, app: FastAPI) -> None:
        super().__init__()
        self._app = app
        self._arrived = asyncio.Event()

    async def record(self, event: Any) -> None:
        self.append(event)
        self._arrived.set()

    async def settle(self) -> None:
        """Wait until every event committed so far has been delivered.

        Notifications reach a listener in commit order, so once a sentinel committed now has
        arrived, everything committed before it has too.
        """
        sentinel = NoteHidden(note_id=uuid4(), fridge_id=uuid4())
        async with self._app.state.uow_factory() as uow:
            await uow.events.publish(sentinel)
            await uow.commit()
        async with asyncio.timeout(5):
            while sentinel not in self:
                self._arrived.clear()
                await self._arrived.wait()
        self.remove(sentinel)


@pytest.fixture
async def events(app: FastAPI) -> EventLog:
    """Every domain event the app receives on its in-process bus."""
    captured = EventLog(app)
    app.state.event_bus.subscribe(captured.record)
    return captured


NewFridge = Callable[..., FridgeFixture]
Workers = Callable[..., TestClient]

# Short enough to keep tests quick, long enough not to flap on a busy machine.
FAST_TIMINGS = {
    "heartbeat_interval": 0.2,
    "presence_ttl": 1.0,
    "cursor_batch_interval": 0.1,
    "cursor_min_interval": 1 / 15,
}


@pytest.fixture
def new_fridge(database_url: str) -> Iterator[NewFridge]:
    """`make_fridge` for synchronous tests (Starlette's TestClient cannot run inside a loop)."""
    created: list[UUID] = []

    def make(capacity: int = 150) -> FridgeFixture:
        async def insert() -> FridgeFixture:
            engine = create_async_engine(database_url, poolclass=NullPool)
            try:
                return await insert_fridge(engine, capacity, timedelta(days=7))
            finally:
                await engine.dispose()

        fridge = asyncio.run(insert())
        created.append(fridge.id)
        return fridge

    yield make

    async def delete() -> None:
        engine = create_async_engine(database_url, poolclass=NullPool)
        try:
            await delete_fridges(engine, created)
        finally:
            await engine.dispose()

    asyncio.run(delete())


@pytest.fixture
def workers(database_url: str) -> Iterator[Workers]:
    """Start app instances on the test database; each call is another uvicorn worker.

    Every TestClient runs its app, lifespan and event loop in a thread of its own, so a note pinned
    through one client reaches the sockets of another one only through PostgreSQL.
    """
    with ExitStack() as stack:

        def start(
            timings: dict[str, float] | None = None, clock: Clock | None = None, **settings: Any
        ) -> TestClient:
            settings = {"trusted_proxy_hops": 1} | settings
            app = create_app(
                make_settings(database_url, **settings),
                RealtimeTimings(**(FAST_TIMINGS | (timings or {}))),
                clock,
            )
            return stack.enter_context(TestClient(app))

        yield start
