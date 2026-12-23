import itertools
import os
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import AsyncExitStack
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

from app.config import Settings
from app.main import create_app


@dataclass(frozen=True)
class FridgeFixture:
    id: UUID
    slug: str
    capacity: int
    note_ttl: timedelta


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
    return Settings(database_url=database_url, ip_hash_secret=IP_HASH_SECRET, **overrides)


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

        async def build(peer: str = "127.0.0.1", **settings: Any) -> AsyncClient:
            app = create_app(make_settings(database_url, **settings))
            await stack.enter_async_context(app.router.lifespan_context(app))
            transport = ASGITransport(app=app, client=(peer, 50000))
            return await stack.enter_async_context(
                AsyncClient(transport=transport, base_url="http://test")
            )

        yield build


@pytest.fixture
async def make_fridge(engine: AsyncEngine) -> AsyncIterator[MakeFridge]:
    """Create throwaway fridges so tests never touch the seeded global fridge."""
    created: list[UUID] = []

    async def make(capacity: int = 150, note_ttl: timedelta = timedelta(days=7)) -> FridgeFixture:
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
        created.append(fridge.id)
        return fridge

    try:
        yield make
    finally:
        async with engine.begin() as conn:
            for fridge_id in created:
                await conn.execute(
                    text(
                        "DELETE FROM note_reports WHERE note_id IN "
                        "(SELECT id FROM notes WHERE fridge_id = :id)"
                    ),
                    {"id": fridge_id},
                )
                await conn.execute(
                    text("DELETE FROM notes WHERE fridge_id = :id"), {"id": fridge_id}
                )
                await conn.execute(text("DELETE FROM fridges WHERE id = :id"), {"id": fridge_id})


@pytest.fixture
async def events(app: FastAPI) -> list[Any]:
    """Every domain event the app publishes on its in-process bus."""
    captured: list[Any] = []

    async def record(event: Any) -> None:
        captured.append(event)

    app.state.event_bus.subscribe(record)
    return captured
