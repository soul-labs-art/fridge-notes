from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from enum import StrEnum
from typing import Literal, NotRequired, TypedDict
from uuid import UUID


class PaperShape(StrEnum):
    SQUARE = "square"
    HEART = "heart"
    FLOWER = "flower"
    STAR = "star"
    CLOUD = "cloud"
    CIRCLE = "circle"
    ROUNDED = "rounded"
    BUBBLE = "bubble"
    BADGE = "badge"


class NoteStatus(StrEnum):
    VISIBLE = "visible"
    HIDDEN = "hidden"
    FALLEN = "fallen"


# Statuses of the notes that belong to the public history: past views, the calendar and shares.
# Any other status (a note removed by moderation, say) never appears there; list it here to show it.
PUBLIC_STATUSES = frozenset({NoteStatus.VISIBLE, NoteStatus.FALLEN})


class NoteText(TypedDict):
    body: str
    x: float
    y: float
    rotation: float
    color: str
    font: str
    size: NotRequired[int]
    width: NotRequired[float]


class Stroke(TypedDict):
    points: list[list[float]]
    color: str
    size: NotRequired[Literal[3, 6, 10]]


class DrawingShape(TypedDict):
    shape: str
    x: float
    y: float
    size: float
    rotation: float
    color: str


class Drawing(TypedDict):
    strokes: list[Stroke]
    shapes: list[DrawingShape]


class StickerPlacement(TypedDict):
    id: str
    x: float
    y: float
    rotation: float
    scale: float


@dataclass(frozen=True)
class ScrubCounts:
    """What one retention scrub forgot."""

    authors_cleared: int
    reports_deleted: int
    visits_deleted: int = 0
    stamps_cleared: int = 0


@dataclass(frozen=True)
class Stamp:
    """A small mark placed on a note: a catalog key and where on the note, normalised 0-1."""

    stamp: str
    x: float
    y: float


@dataclass(frozen=True)
class StampView:
    """The stamps of one note as one visitor sees them: never how many there are."""

    shown: tuple[Stamp, ...] = ()
    mine: Stamp | None = None


@dataclass(frozen=True)
class DayVisitors:
    """A visit count with the UTC date of its reference point."""

    date: date
    count: int


@dataclass(frozen=True)
class VisitOutcome:
    """The lifetime total and whether this visit was the visitor's first of the day."""

    count: int
    new: bool


@dataclass(frozen=True)
class Fridge:
    id: UUID
    slug: str
    name: str
    capacity: int
    note_ttl: timedelta
    report_threshold: int
    created_at: datetime


@dataclass(frozen=True)
class Note:
    id: UUID
    fridge_id: UUID
    texts: list[NoteText]
    paper: str
    paper_shape: PaperShape
    x: float
    y: float
    rotation: float
    drawing: Drawing
    stickers: list[StickerPlacement]
    author_hash: bytes | None = field(repr=False)
    status: NoteStatus
    report_count: int
    created_at: datetime
    expires_at: datetime
    fell_at: datetime | None
    z: int | None = None
    # SHA-256 of the key that lets the author withdraw the note; none for notes older than keys.
    withdraw_key_hash: bytes | None = field(default=None, repr=False)
