from datetime import date, datetime, timedelta
from uuid import UUID

from sqlalchemy import (
    REAL,
    BigInteger,
    Date,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Identity,
    Index,
    Interval,
    LargeBinary,
    Text,
    text,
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
    report_threshold: Mapped[int] = mapped_column(server_default=text("3"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class NoteRow(Base):
    __tablename__ = "notes"
    __table_args__ = (
        Index("ix_notes_fridge_status_created_at", "fridge_id", "status", "created_at"),
        Index("ix_notes_author_hash_created_at", "author_hash", "created_at"),
        Index("ix_notes_fridge_status_expires_at", "fridge_id", "status", "expires_at"),
        Index("ix_notes_fridge_created_at", "fridge_id", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    fridge_id: Mapped[UUID] = mapped_column(ForeignKey("fridges.id"))
    texts: Mapped[list[NoteText]] = mapped_column(JSONB)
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
    withdraw_key_hash: Mapped[bytes | None]
    z: Mapped[int] = mapped_column(BigInteger, Identity(always=True), unique=True)


class FridgeVisitRow(Base):
    """One visitor (a client hash) on one UTC day; deleted by the retention scrub."""

    __tablename__ = "fridge_visits"

    fridge_id: Mapped[UUID] = mapped_column(ForeignKey("fridges.id"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    visitor_hash: Mapped[bytes] = mapped_column(LargeBinary, primary_key=True)


class FridgeVisitorTotalRow(Base):
    """The number of distinct visitors of a fridge on a UTC day; kept forever."""

    __tablename__ = "fridge_visitor_totals"

    fridge_id: Mapped[UUID] = mapped_column(ForeignKey("fridges.id"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    count: Mapped[int]


class FridgeVisitLifetimeTotalRow(Base):
    __tablename__ = "fridge_visit_lifetime_totals"

    fridge_id: Mapped[UUID] = mapped_column(
        ForeignKey("fridges.id", ondelete="CASCADE"), primary_key=True
    )
    count: Mapped[int] = mapped_column(BigInteger)


class FridgeVisitTimeRow(Base):
    """Anonymous historical counts. No visit identity is linked to the timestamp."""

    __tablename__ = "fridge_visit_times"

    fridge_id: Mapped[UUID] = mapped_column(
        ForeignKey("fridges.id", ondelete="CASCADE"), primary_key=True
    )
    visited_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    count: Mapped[int]


class NoteStampRow(Base):
    """A stamp one visitor put on a note; moving or removing it closes the row, the past stays."""

    __tablename__ = "note_stamps"
    __table_args__ = (
        Index(
            "uq_note_stamps_active",
            "note_id",
            "stamper_hash",
            unique=True,
            postgresql_where=text("stamper_hash IS NOT NULL AND removed_at IS NULL"),
        ),
        Index("ix_note_stamps_note_created", "note_id", "created_at"),
        Index(
            "ix_note_stamps_hash_created",
            "stamper_hash",
            "created_at",
            postgresql_where=text("stamper_hash IS NOT NULL"),
        ),
        Index(
            "ix_note_stamps_hash_removed",
            "stamper_hash",
            "removed_at",
            postgresql_where=text("stamper_hash IS NOT NULL AND removed_at IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    note_id: Mapped[UUID] = mapped_column(ForeignKey("notes.id", ondelete="CASCADE"))
    stamper_hash: Mapped[bytes | None]
    stamp: Mapped[str] = mapped_column(Text)
    x: Mapped[float] = mapped_column(Float)
    y: Mapped[float] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class NoteReportRow(Base):
    __tablename__ = "note_reports"
    __table_args__ = (
        Index("ix_note_reports_reporter_hash_created_at", "reporter_hash", "created_at"),
    )

    note_id: Mapped[UUID] = mapped_column(ForeignKey("notes.id"), primary_key=True)
    reporter_hash: Mapped[bytes] = mapped_column(LargeBinary, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
