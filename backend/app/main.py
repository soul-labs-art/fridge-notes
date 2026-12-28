import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from functools import partial

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.body_limit import PinBodyLimitMiddleware
from app.api.catalog import router as catalog_router
from app.api.errors import register_error_handlers
from app.api.fridges import router as fridges_router
from app.api.health import router as health_router
from app.api.realtime import FridgeHub, RealtimeTimings
from app.api.shares import router as shares_router
from app.api.ws import router as ws_router
from app.application.scrub_retention import ScrubRetention
from app.config import Settings, get_settings
from app.domain.events import DomainEvent, NoteHidden
from app.domain.ports import Clock
from app.infrastructure.client_identity import HmacClientIdentity
from app.infrastructure.event_bus import InProcessEventBus
from app.infrastructure.periodic_job import PeriodicJob
from app.infrastructure.pg_listener import PgNotificationListener, asyncpg_dsn
from app.infrastructure.pg_notify import (
    EVENTS_CHANNEL,
    LIVE_CHANNEL,
    PgEventReceiver,
    PgLiveSignals,
)
from app.infrastructure.rate_limiter import RateRule, SlidingWindowRateLimiter
from app.infrastructure.retention_store import PgRetentionStore
from app.infrastructure.share_images import ShareImages
from app.infrastructure.text_filter import WordlistTextFilter
from app.infrastructure.unit_of_work import SqlAlchemyUnitOfWork

logger = logging.getLogger(__name__)

LISTENER_STARTUP_WAIT = 5.0  # seconds; the app starts anyway, the listener keeps retrying


def create_app(
    settings: Settings | None = None,
    timings: RealtimeTimings | None = None,
    clock: Clock | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    database_url = settings.database_url.get_secret_value()
    engine = create_async_engine(database_url)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    uow_factory = partial(SqlAlchemyUnitOfWork, sessions)
    # Events cross workers through PostgreSQL; this bus only hands them to this worker's sockets.
    event_bus = InProcessEventBus()
    hub = FridgeHub(PgLiveSignals(engine), timings or RealtimeTimings())
    event_bus.subscribe(hub.on_event)
    share_images = ShareImages(settings.share_renderer_url)

    async def invalidate_share_images(event: DomainEvent) -> None:
        if isinstance(event, NoteHidden):
            share_images.invalidate(event.note_id)

    event_bus.subscribe(invalidate_share_images)
    listener = PgNotificationListener(
        asyncpg_dsn(database_url),
        {
            EVENTS_CHANNEL: PgEventReceiver(uow_factory, event_bus).handle,
            LIVE_CHANNEL: hub.handle_signal,
        },
        on_connected=hub.request_sync,
        on_lost=hub.listener_lost,
    )

    # Every worker runs this; the store's advisory lock lets only one of them scrub at a time.
    retention_job = PeriodicJob(
        "retention scrub",
        ScrubRetention(PgRetentionStore(sessions), timedelta(days=settings.retention_days)).execute,
        settings.retention_scrub_interval_seconds,
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        await listener.start()
        try:
            await asyncio.wait_for(listener.wait_connected(), LISTENER_STARTUP_WAIT)
        except TimeoutError:
            logger.warning("the listener is not connected yet; realtime starts when it is")
        await hub.start()
        await retention_job.start()
        try:
            yield
        finally:
            await retention_job.stop()
            await hub.stop()
            await listener.stop()
            await engine.dispose()

    app = FastAPI(title="fridge-notes", lifespan=lifespan)
    app.state.uow_factory = uow_factory
    app.state.share_images = share_images
    app.state.public_origin = settings.public_origin.rstrip("/")
    app.state.event_bus = event_bus
    app.state.clock = clock or (lambda: datetime.now(UTC))
    app.state.hub = hub
    app.state.cors_origins = settings.cors_origins
    app.state.client_identity = HmacClientIdentity(
        settings.ip_hash_secret.get_secret_value().encode()
    )
    app.state.trusted_proxy_hops = settings.trusted_proxy_hops
    hour = timedelta(hours=1)
    app.state.note_rate_limiter = SlidingWindowRateLimiter(
        RateRule(1, timedelta(seconds=settings.note_interval_seconds)),
        RateRule(settings.notes_per_hour, hour),
    )
    app.state.report_rate_limiter = SlidingWindowRateLimiter(
        RateRule(settings.reports_per_hour, hour)
    )
    app.state.text_filter = WordlistTextFilter()
    app.state.stamp_rate_limiter = SlidingWindowRateLimiter(
        RateRule(settings.stamps_per_hour, hour)
    )
    # Added before CORS so that CORS wraps it and its 413 carries the CORS headers too.
    app.add_middleware(PinBodyLimitMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["*"],
    )
    register_error_handlers(app)
    app.include_router(health_router)
    app.include_router(catalog_router)
    app.include_router(fridges_router)
    app.include_router(shares_router)
    app.include_router(ws_router)
    return app
