from datetime import UTC, datetime
from uuid import UUID

from app.domain.entities import LikeStats
from app.domain.errors import FridgeNotFoundError, NoteNotFoundError, RateLimitedError
from app.domain.events import NoteLikes
from app.domain.ports import ClientIdentity, RateLimiter, UnitOfWorkFactory


class LikeNote:
    def __init__(
        self, uow_factory: UnitOfWorkFactory, identity: ClientIdentity, limiter: RateLimiter
    ) -> None:
        self._uow_factory = uow_factory
        self._identity = identity
        self._limiter = limiter

    async def execute(self, slug: str, raw_id: str, client_ip: str, liked: bool) -> LikeStats:
        liker_hash = self._identity.hash(client_ip)
        async with self._uow_factory() as uow:
            # Share the fridge lock with pinning and reporting so a concurrent removal
            # cannot race the visibility check or the count sent to other visitors.
            fridge = await uow.fridges.get_by_slug_for_update(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            try:
                note_id = UUID(raw_id)
            except ValueError:
                raise NoteNotFoundError(raw_id) from None
            now = datetime.now(UTC)
            if await uow.notes.get_visible(fridge.id, note_id, now) is None:
                raise NoteNotFoundError(raw_id)
            stats = (await uow.likes.stats([note_id], liker_hash=liker_hash)).get(
                note_id, LikeStats()
            )
            if stats.liked == liked:
                return stats
            previous = await uow.likes.changed_since(
                fridge.id, liker_hash, now - self._limiter.window
            )
            retry_after = self._limiter.retry_after(previous, now)
            if retry_after is not None:
                raise RateLimitedError(retry_after)
            changed = await uow.likes.set_liked(note_id, liker_hash, now, liked)
            if not changed:
                # Retention can clear a hash between looking up the like and removing it.
                return LikeStats(stats.count)
            result = LikeStats(stats.count + (1 if liked else -1), liked)
            await uow.events.publish(NoteLikes(note_id, fridge.id, result.count))
            await uow.commit()
            return result
