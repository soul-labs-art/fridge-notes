import unicodedata
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)
from pydantic_core import PydanticCustomError

from app.application.pin_note import PinnedNote, PinNoteCommand
from app.domain import catalog
from app.domain.entities import (
    Drawing,
    DrawingShape,
    Note,
    NoteText,
    PaperShape,
    Stamp,
    StampView,
    StickerPlacement,
    Stroke,
)


def _member_of(allowed: frozenset[str], label: str) -> AfterValidator:
    def check(value: str) -> str:
        if value not in allowed:
            raise ValueError(f"unknown {label}")
        return value

    return AfterValidator(check)


Paper = Annotated[str, _member_of(catalog.PAPER_KEYS, "paper")]
Ink = Annotated[str, _member_of(catalog.INK_KEYS, "ink")]
Font = Annotated[str, _member_of(catalog.FONT_KEYS, "font")]
ShapeKey = Annotated[str, _member_of(catalog.SHAPE_KEYS, "shape")]
StickerId = Annotated[str, _member_of(catalog.STICKER_IDS, "sticker")]
StampKey = Annotated[str, _member_of(catalog.STAMP_KEYS, "stamp")]
# Positions are normalised to the door or to the note; NaN and infinity are never valid.
Unit = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Angle = Annotated[
    float,
    Field(ge=-catalog.OBJECT_ROTATION_MAX, le=catalog.OBJECT_ROTATION_MAX, allow_inf_nan=False),
]


class StrictModel(BaseModel):
    """Request bodies take exactly the documented keys and types: no extras, no coercion."""

    model_config = ConfigDict(extra="forbid", strict=True)


def _invisible(char: str) -> bool:
    # Whitespace, and format characters such as U+200B, U+200C, U+200D, U+2060 and U+FEFF.
    return char.isspace() or unicodedata.category(char) == "Cf"


def _printable(body: str) -> str:
    # PostgreSQL cannot store U+0000 in text/jsonb, and a note of blanks or of invisible
    # characters says nothing.
    if "\x00" in body or all(_invisible(char) for char in body):
        raise ValueError("text must be printable")
    return body


class TextIn(StrictModel):
    body: Annotated[
        str, Field(min_length=1, max_length=catalog.TEXT_MAX), AfterValidator(_printable)
    ]
    x: Unit
    y: Unit
    rotation: Annotated[
        float,
        Field(ge=-catalog.TEXT_ROTATION_MAX, le=catalog.TEXT_ROTATION_MAX, allow_inf_nan=False),
    ]
    color: Ink
    font: Font
    size: Annotated[int, Field(ge=16, le=48)] | None = None
    width: Annotated[float, Field(ge=0.2, le=1, allow_inf_nan=False)] | None = None

    def to_text(self) -> NoteText:
        text = NoteText(
            body=self.body,
            x=self.x,
            y=self.y,
            rotation=self.rotation,
            color=self.color,
            font=self.font,
        )
        if self.size is not None:
            text["size"] = self.size
        if self.width is not None:
            text["width"] = self.width
        return text


class StrokeIn(StrictModel):
    points: Annotated[
        list[Annotated[list[Unit], Field(min_length=2, max_length=2)]],
        Field(min_length=1, max_length=catalog.POINTS_MAX),
    ]
    color: Ink
    size: Literal[3, 6, 10] | None = None

    def to_stroke(self) -> Stroke:
        stroke = Stroke(points=self.points, color=self.color)
        if self.size is not None:
            stroke["size"] = self.size
        return stroke


class ShapeIn(StrictModel):
    shape: ShapeKey
    x: Unit
    y: Unit
    size: Annotated[float, Field(gt=0, le=1, allow_inf_nan=False)]
    rotation: Angle
    color: Ink


class DrawingIn(StrictModel):
    strokes: Annotated[list[StrokeIn], Field(max_length=catalog.STROKES_MAX)]
    shapes: Annotated[list[ShapeIn], Field(max_length=catalog.DRAWING_SHAPES_MAX)]

    @field_validator("strokes")
    @classmethod
    def _limit_points(cls, strokes: list[StrokeIn]) -> list[StrokeIn]:
        if sum(len(stroke.points) for stroke in strokes) > catalog.POINTS_MAX:
            raise ValueError("too many points")
        return strokes


class StickerIn(StrictModel):
    id: StickerId
    x: Unit
    y: Unit
    rotation: Angle
    scale: Annotated[
        float,
        Field(ge=catalog.STICKER_SCALE_MIN, le=catalog.STICKER_SCALE_MAX, allow_inf_nan=False),
    ]


class NoteIn(StrictModel):
    paper: Paper
    # The body is parsed JSON, so the enum is given as its string value, which strict mode refuses.
    paper_shape: Annotated[PaperShape, Field(strict=False)]
    x: Unit
    y: Unit
    rotation: Annotated[
        float,
        Field(ge=-catalog.ROTATION_MAX, le=catalog.ROTATION_MAX, allow_inf_nan=False),
    ]
    texts: Annotated[list[TextIn], Field(max_length=catalog.TEXTS_MAX)]
    drawing: DrawingIn
    stickers: Annotated[list[StickerIn], Field(max_length=catalog.STICKERS_MAX)]

    @field_validator("texts")
    @classmethod
    def _limit_total(cls, texts: list[TextIn]) -> list[TextIn]:
        if sum(len(box.body) for box in texts) > catalog.TEXT_MAX:
            raise ValueError("too much text")
        return texts

    @model_validator(mode="after")
    def _not_empty(self) -> "NoteIn":
        if (
            not self.texts
            and not self.drawing.strokes
            and not self.drawing.shapes
            and not self.stickers
        ):
            raise PydanticCustomError(
                "empty_note", "a note must carry text, a stroke, a shape or a sticker"
            )
        return self

    def to_command(self, fridge_slug: str, client_ip: str) -> PinNoteCommand:
        return PinNoteCommand(
            fridge_slug=fridge_slug,
            client_ip=client_ip,
            paper=self.paper,
            paper_shape=self.paper_shape,
            x=self.x,
            y=self.y,
            rotation=self.rotation,
            texts=[box.to_text() for box in self.texts],
            drawing=Drawing(
                strokes=[stroke.to_stroke() for stroke in self.drawing.strokes],
                shapes=[
                    DrawingShape(
                        shape=s.shape,
                        x=s.x,
                        y=s.y,
                        size=s.size,
                        rotation=s.rotation,
                        color=s.color,
                    )
                    for s in self.drawing.shapes
                ],
            ),
            stickers=[
                StickerPlacement(id=s.id, x=s.x, y=s.y, rotation=s.rotation, scale=s.scale)
                for s in self.stickers
            ],
        )


class StampIn(StrictModel):
    stamp: StampKey
    x: Unit
    y: Unit

    def to_stamp(self) -> Stamp:
        return Stamp(stamp=self.stamp, x=self.x, y=self.y)


class StampOut(BaseModel):
    stamp: str
    x: float
    y: float

    @classmethod
    def from_stamp(cls, stamp: Stamp) -> "StampOut":
        return cls(stamp=stamp.stamp, x=stamp.x, y=stamp.y)


class NoteOut(BaseModel):
    """A note as visitors see it: never the author hash, status or report count, and never how
    many stamps it has: `stamps` holds the most recent few and `my_stamp` is the reader's own."""

    id: UUID
    z: int
    paper: str
    paper_shape: PaperShape
    x: float
    y: float
    rotation: float
    texts: list[NoteText]
    drawing: Drawing
    stickers: list[StickerPlacement]
    created_at: datetime
    expires_at: datetime
    stamps: list[StampOut]
    my_stamp: StampOut | None

    @classmethod
    def from_note(cls, note: Note, stamps: StampView | None = None) -> "NoteOut":
        assert note.z is not None
        stamps = stamps or StampView()
        return cls(
            id=note.id,
            z=note.z,
            paper=note.paper,
            paper_shape=note.paper_shape,
            x=note.x,
            y=note.y,
            rotation=note.rotation,
            texts=note.texts,
            drawing=note.drawing,
            stickers=note.stickers,
            created_at=note.created_at,
            expires_at=note.expires_at,
            stamps=[StampOut.from_stamp(stamp) for stamp in stamps.shown],
            my_stamp=None if stamps.mine is None else StampOut.from_stamp(stamps.mine),
        )


class PinnedNoteOut(NoteOut):
    """The answer to pinning: the note plus the key to withdraw it, shown here and nowhere else."""

    withdraw_key: str

    @classmethod
    def from_pinned(cls, pinned: PinnedNote) -> "PinnedNoteOut":
        note = NoteOut.from_note(pinned.note)
        return cls(**note.model_dump(), withdraw_key=pinned.withdraw_key)


class NotesOut(BaseModel):
    at: datetime
    notes: list[NoteOut]


class CalendarDayOut(BaseModel):
    date: date
    note_count: int
    visitors: int


class CalendarOut(BaseModel):
    days: list[CalendarDayOut]


class NotePinnedMessage(BaseModel):
    type: Literal["note.pinned"] = "note.pinned"
    note: NoteOut


class NoteFallenMessage(BaseModel):
    type: Literal["note.fallen"] = "note.fallen"
    id: UUID
    fell_at: datetime
    reason: Literal["capacity"]


class NoteHiddenMessage(BaseModel):
    type: Literal["note.hidden"] = "note.hidden"
    id: UUID


class NoteWithdrawnMessage(BaseModel):
    type: Literal["note.withdrawn"] = "note.withdrawn"
    id: UUID


class NoteStampsMessage(BaseModel):
    """The stamps a note shows now, the same for every socket: no `my_stamp`."""

    type: Literal["note.stamps"] = "note.stamps"
    id: UUID
    stamps: list[StampOut]


class StampsOut(BaseModel):
    """The answer to placing or removing a stamp: what the note shows and the visitor's own."""

    stamps: list[StampOut]
    my_stamp: StampOut | None

    @classmethod
    def from_view(cls, view: StampView) -> "StampsOut":
        return cls(
            stamps=[StampOut.from_stamp(stamp) for stamp in view.shown],
            my_stamp=None if view.mine is None else StampOut.from_stamp(view.mine),
        )


class PresenceMessage(BaseModel):
    type: Literal["presence"] = "presence"
    count: int


class KitchenPresenceMessage(PresenceMessage):
    """The live kitchen list uses the same ephemeral IDs as the cursors."""

    members: list[str]
    you: str


class VisitorsMessage(BaseModel):
    type: Literal["visitors"] = "visitors"
    date: date
    count: int


class VisitorsOut(BaseModel):
    date: date
    count: int


class CursorOut(BaseModel):
    """A ghost cursor: `id` is random per connection and says nothing about its owner."""

    id: str
    x: float
    y: float


class CursorsMessage(BaseModel):
    type: Literal["cursors"] = "cursors"
    cursors: list[CursorOut]


class CursorIn(StrictModel):
    """The only message a client sends over the socket; x and y are normalised to the fridge."""

    type: Literal["cursor"]
    x: Unit
    y: Unit


class ReportOut(BaseModel):
    hidden: bool


class FridgeOut(BaseModel):
    slug: str
    name: str
    capacity: int
    note_ttl_seconds: int
    visible_count: int


class SwatchOut(BaseModel):
    key: str
    color: str


class LimitsOut(BaseModel):
    text_max: int
    strokes_max: int
    points_max: int
    stickers_max: int
    rotation_max: int


class StickerGroupOut(BaseModel):
    key: str
    stickers: list[str]


class CatalogOut(BaseModel):
    papers: list[SwatchOut]
    inks: list[SwatchOut]
    fonts: list[str]
    paper_shapes: list[str]
    shapes: list[str]
    stickers: list[str]
    sticker_groups: list[StickerGroupOut]
    stamps: list[str]
    limits: LimitsOut
