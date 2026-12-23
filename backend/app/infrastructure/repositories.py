from dataclasses import replace
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import Fridge, Note
from app.infrastructure.models import FridgeRow, NoteRow


class SqlAlchemyFridgeRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_slug(self, slug: str) -> Fridge | None:
        row = await self._session.scalar(select(FridgeRow).where(FridgeRow.slug == slug))
        if row is None:
            return None
        return Fridge(
            id=row.id,
            slug=row.slug,
            name=row.name,
            capacity=row.capacity,
            note_ttl=row.note_ttl,
            created_at=row.created_at,
        )


class SqlAlchemyNoteRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, note: Note) -> Note:
        row = NoteRow(
            id=note.id,
            fridge_id=note.fridge_id,
            text=note.text,
            paper=note.paper,
            paper_shape=note.paper_shape,
            x=note.x,
            y=note.y,
            rotation=note.rotation,
            drawing=note.drawing,
            stickers=note.stickers,
            author_hash=note.author_hash,
            status=note.status,
            report_count=note.report_count,
            created_at=note.created_at,
            expires_at=note.expires_at,
            fell_at=note.fell_at,
        )
        self._session.add(row)
        await self._session.flush()
        return replace(note, z=row.z)

    async def get(self, note_id: UUID) -> Note | None:
        row = await self._session.get(NoteRow, note_id)
        if row is None:
            return None
        return Note(
            id=row.id,
            fridge_id=row.fridge_id,
            text=row.text,
            paper=row.paper,
            paper_shape=row.paper_shape,
            x=row.x,
            y=row.y,
            rotation=row.rotation,
            drawing=row.drawing,
            stickers=row.stickers,
            author_hash=row.author_hash,
            status=row.status,
            report_count=row.report_count,
            created_at=row.created_at,
            expires_at=row.expires_at,
            fell_at=row.fell_at,
            z=row.z,
        )
