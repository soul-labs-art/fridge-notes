from datetime import UTC, datetime
from uuid import UUID

from app.domain.entities import Stamp, StampView
from app.domain.errors import FridgeNotFoundError, NoteNotFoundError, RateLimitedError
from app.domain.events import NoteStamps
from app.domain.ports import ClientIdentity, RateLimiter, UnitOfWorkFactory


class StampNote:
    """One stamp per visitor per note: placing again moves it, removing takes it off."""

    def __init__(
        self, uow_factory: UnitOfWorkFactory, identity: ClientIdentity, limiter: RateLimiter
    ) -> None:
        self._uow_factory = uow_factory
        self._identity = identity
        self._limiter = limiter

    async def place(self, slug: str, raw_id: str, client_ip: str, stamp: Stamp) -> StampView:
        return await self._set(slug, raw_id, client_ip, stamp)

    async def remove(self, slug: str, raw_id: str, client_ip: str) -> StampView:
        return await self._set(slug, raw_id, client_ip, None)

    async def _set(self, slug: str, raw_id: str, client_ip: str, stamp: Stamp | None) -> StampView:
        stamper_hash = self._identity.hash(client_ip)
        async with self._uow_factory() as uow:
            # Share the fridge lock with pinning, reporting and withdrawing so a concurrent removal
            # cannot race the visibility check, and two requests of one visitor never both think
            # they have no stamp yet (the unique index on active stamps is the backstop).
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
            current = (await uow.stamps.views([note_id], stamper_hash=stamper_hash)).get(
                note_id, StampView()
            )
            if current.mine == stamp:
                return current
            previous = await uow.stamps.changed_since(
                fridge.id, stamper_hash, now - self._limiter.window
            )
            retry_after = self._limiter.retry_after(previous, now)
            if retry_after is not None:
                raise RateLimitedError(retry_after)
            if stamp is not None:
                await uow.stamps.place(note_id, stamper_hash, stamp, now)
            elif not await uow.stamps.remove(note_id, stamper_hash, now):
                # Retention can clear a hash between looking up the stamp and removing it.
                return StampView(current.shown)
            result = (await uow.stamps.views([note_id], stamper_hash=stamper_hash)).get(
                note_id, StampView()
            )
            await uow.events.publish(NoteStamps(note_id, fridge.id, result.shown))
            await uow.commit()
            return result
