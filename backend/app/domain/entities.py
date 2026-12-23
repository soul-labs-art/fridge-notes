from dataclasses import dataclass, field
from datetime import datetime, timedelta
from enum import StrEnum
from typing import TypedDict
from uuid import UUID


class PaperShape(StrEnum):
    SQUARE = "square"
    HEART = "heart"
    FLOWER = "flower"
    STAR = "star"
    CLOUD = "cloud"
    CIRCLE = "circle"


class NoteStatus(StrEnum):
    VISIBLE = "visible"
    HIDDEN = "hidden"
    FALLEN = "fallen"


class NoteText(TypedDict):
    body: str
    x: float
    y: float
    color: str
    font: str


class Stroke(TypedDict):
    points: list[list[float]]
    color: str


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
    text: NoteText | None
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
