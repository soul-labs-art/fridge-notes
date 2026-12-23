import logging
from datetime import UTC, datetime, timedelta

from app.domain.entities import ScrubCounts
from app.domain.ports import RetentionStore

logger = logging.getLogger(__name__)


class ScrubRetention:
    """Forget who pinned and who reported once that is older than the retention period (L22).

    Notes are never deleted: only the pseudonym that links them to a visitor goes away.
    """

    def __init__(self, store: RetentionStore, retention: timedelta) -> None:
        self._store = store
        self._retention = retention

    async def execute(self) -> ScrubCounts | None:
        counts = await self._store.scrub(datetime.now(UTC) - self._retention)
        if counts is None:
            logger.info("retention scrub skipped: another worker is running it")
        else:
            logger.info(
                "retention scrub: %d author hashes cleared, %d reports deleted",
                counts.authors_cleared,
                counts.reports_deleted,
            )
        return counts
