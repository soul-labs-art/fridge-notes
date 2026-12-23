"""Keys and limits a note may use. The single source of truth for validation and the API."""

from dataclasses import dataclass

from app.domain.entities import PaperShape


@dataclass(frozen=True)
class Swatch:
    key: str
    color: str


TEXT_MAX = 280  # per box, and for all the boxes of a note together
TEXTS_MAX = 6
TEXT_ROTATION_MAX = 180
STROKES_MAX = 64
POINTS_MAX = 2000
STICKERS_MAX = 12
ROTATION_MAX = 12
# Drawing shapes share the stroke cap so a drawing stays bounded; stickers/shapes rotate freely.
DRAWING_SHAPES_MAX = STROKES_MAX
OBJECT_ROTATION_MAX = 360
STICKER_SCALE_MIN = 0.4
STICKER_SCALE_MAX = 3.5

PAPERS = (
    Swatch("yellow", "#fff2a0"),
    Swatch("pink", "#ffcfdc"),
    Swatch("sky", "#cfeaff"),
    Swatch("mint", "#d5f5df"),
    Swatch("white", "#ffffff"),
)
INKS = (
    Swatch("black", "#1f2937"),
    Swatch("blue", "#1f4fd1"),
    Swatch("red", "#c0262d"),
    Swatch("green", "#1f7a3a"),
    Swatch("violet", "#6d28a8"),
    Swatch("orange", "#a4510b"),
)
FONTS = ("caveat", "gaegu", "patrick-hand", "reenie-beanie", "shadows-into-light")
PAPER_SHAPES = tuple(shape.value for shape in PaperShape)
SHAPES = ("heart", "star", "flower", "sun", "cloud", "arrow", "circle", "smile")
# OpenMoji hexcodes: fruit and vegetables, dairy and bakery, sweets, drinks and cutlery, cute.
STICKERS = (
    "1F34E", "1F34A", "1F34B", "1F34C", "1F349", "1F347", "1F353", "1F352", "1F351", "1F34D",
    "1F955", "1F33D", "1F966", "1F345",
    "1F9C0", "1F95A", "1F95B", "1F35E", "1F950", "1F355", "1F36A", "1F370", "1F9C1", "1F36B",
    "1F36D", "1F366", "1F369", "1F36F",
    "2615", "1F375", "1F9C3", "1F9CA", "1F374",
    "1F431", "1F436", "1F430", "1F41D", "1F338", "1F308", "1F496",
)  # fmt: skip

PAPER_KEYS = frozenset(swatch.key for swatch in PAPERS)
INK_KEYS = frozenset(swatch.key for swatch in INKS)
FONT_KEYS = frozenset(FONTS)
SHAPE_KEYS = frozenset(SHAPES)
STICKER_IDS = frozenset(STICKERS)
