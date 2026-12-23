from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import (
    REAL,
    BigInteger,
    DateTime,
    Enum,
    ForeignKey,
    Identity,
    Index,
    Interval,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.domain.entities import Drawing, NoteStatus, NoteText, PaperShape, StickerPlacement


class Base(DeclarativeBase):
    pass


class FridgeRow(Base):
    __tablename__ = "fridges"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(Text, unique=True)
    name: Mapped[str] = mapped_column(Text)
    capacity: Mapped[int]
    note_ttl: Mapped[timedelta] = mapped_column(Interval)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class NoteRow(Base):
    __tablename__ = "notes"
    __table_args__ = (
        Index("ix_notes_fridge_status_created_at", "fridge_id", "status", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    fridge_id: Mapped[UUID] = mapped_column(ForeignKey("fridges.id"))
    text: Mapped[NoteText | None] = mapped_column(JSONB(none_as_null=True))
    paper: Mapped[str] = mapped_column(Text)
    paper_shape: Mapped[PaperShape] = mapped_column(
        Enum(
            PaperShape, name="paper_shape", values_callable=lambda shapes: [s.value for s in shapes]
        )
    )
    x: Mapped[float] = mapped_column(REAL)
    y: Mapped[float] = mapped_column(REAL)
    rotation: Mapped[float] = mapped_column(REAL)
    drawing: Mapped[Drawing] = mapped_column(JSONB)
    stickers: Mapped[list[StickerPlacement]] = mapped_column(JSONB)
    author_hash: Mapped[bytes | None]
    status: Mapped[NoteStatus] = mapped_column(
        Enum(
            NoteStatus,
            name="note_status",
            values_callable=lambda statuses: [s.value for s in statuses],
        )
    )
    report_count: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    fell_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    z: Mapped[int] = mapped_column(BigInteger, Identity(always=True), unique=True)
