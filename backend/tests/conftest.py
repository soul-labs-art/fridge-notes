import os
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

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


@pytest.fixture
async def app(database_url: str) -> AsyncIterator[FastAPI]:
    settings = Settings(database_url=database_url, ip_hash_secret="a-long-enough-secret-value")
    app = create_app(settings)
    async with app.router.lifespan_context(app):
        yield app


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client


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
