import hashlib
import hmac
import secrets
from uuid import UUID

from app.domain.errors import FridgeNotFoundError, NoteNotFoundError, NotYourNoteError
from app.domain.events import NoteWithdrawn
from app.domain.ports import UnitOfWorkFactory

KEY_BYTES = 32  # 256 bits: guessing one is infeasible, so no rate limit guards it


def new_withdraw_key() -> str:
    return secrets.token_urlsafe(KEY_BYTES)


def hash_withdraw_key(key: str) -> bytes:
    return hashlib.sha256(key.encode()).digest()


class WithdrawNote:
    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, slug: str, raw_id: str, key: str | None) -> None:
        async with self._uow_factory() as uow:
            # Share the fridge lock with pinning, reporting and stamping: a note is never removed
            # while one of them is deciding what to do with it.
            fridge = await uow.fridges.get_by_slug_for_update(slug)
            if fridge is None:
                raise FridgeNotFoundError(slug)
            try:
                note_id = UUID(raw_id)
            except ValueError:  # no note has an id that is no UUID
                raise NoteNotFoundError(raw_id) from None
            # Publicly shown, expired or fallen included: those are still in the memories.
            note = await uow.notes.get_public(fridge.id, note_id)
            if note is None:
                raise NoteNotFoundError(raw_id)
            if (
                key is None
                or note.withdraw_key_hash is None
                or not hmac.compare_digest(hash_withdraw_key(key), note.withdraw_key_hash)
            ):
                raise NotYourNoteError(raw_id)
            await uow.notes.delete(note.id)
            await uow.events.publish(NoteWithdrawn(note.id, fridge.id))
            await uow.commit()
