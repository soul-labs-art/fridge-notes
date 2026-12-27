from types import TracebackType
from typing import Self

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.ports import (
    EventBus,
    FridgeRepository,
    NoteRepository,
    ReportRepository,
    StampRepository,
    VisitorRepository,
)
from app.infrastructure.pg_notify import PgEventBus
from app.infrastructure.repositories import (
    SqlAlchemyFridgeRepository,
    SqlAlchemyNoteRepository,
    SqlAlchemyReportRepository,
    SqlAlchemyStampRepository,
    SqlAlchemyVisitorRepository,
)


class SqlAlchemyUnitOfWork:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session = session_factory()
        self.fridges: FridgeRepository = SqlAlchemyFridgeRepository(self._session)
        self.notes: NoteRepository = SqlAlchemyNoteRepository(self._session)
        self.reports: ReportRepository = SqlAlchemyReportRepository(self._session)
        self.visitors: VisitorRepository = SqlAlchemyVisitorRepository(self._session)
        self.stamps: StampRepository = SqlAlchemyStampRepository(self._session)
        self.events: EventBus = PgEventBus(self._session)

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        # Closing the session rolls back anything that was not committed.
        await self._session.close()

    async def commit(self) -> None:
        await self._session.commit()
