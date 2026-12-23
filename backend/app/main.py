from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from functools import partial

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.catalog import router as catalog_router
from app.api.errors import register_error_handlers
from app.api.fridges import router as fridges_router
from app.api.health import router as health_router
from app.config import Settings, get_settings
from app.infrastructure.event_bus import InProcessEventBus
from app.infrastructure.unit_of_work import SqlAlchemyUnitOfWork


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    engine = create_async_engine(settings.database_url.get_secret_value())

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        yield
        await engine.dispose()

    app = FastAPI(title="fridge-notes", lifespan=lifespan)
    app.state.uow_factory = partial(
        SqlAlchemyUnitOfWork, async_sessionmaker(engine, expire_on_commit=False)
    )
    app.state.event_bus = InProcessEventBus()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )
    register_error_handlers(app)
    app.include_router(health_router)
    app.include_router(catalog_router)
    app.include_router(fridges_router)
    return app
