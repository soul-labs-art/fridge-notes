"""Keys and limits a note may use. The single source of truth for validation and the API."""

import json
from dataclasses import dataclass
from pathlib import Path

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
STAMPS_SHOWN_MAX = 5  # the most recent stamps a note shows; how many it has is never told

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
    Swatch("rose", "#e981a6"),
    Swatch("peach", "#f29a70"),
    Swatch("honey", "#deac36"),
    Swatch("sage", "#73b78f"),
    Swatch("periwinkle", "#769ddd"),
    Swatch("lavender", "#ac89db"),
)
FONTS = ("caveat", "gaegu", "patrick-hand", "reenie-beanie", "shadows-into-light")
PAPER_SHAPES = tuple(shape.value for shape in PaperShape)
_assets = json.loads(Path(__file__).with_name("catalog_assets.json").read_text(encoding="utf-8"))
_d2 = json.loads(Path(__file__).with_name("catalog_d2.json").read_text(encoding="utf-8"))
LEGACY_SHAPE_ICONS: dict[str, str] = {
    item["key"]: item["icon"] for item in _assets["shapes"]["shapes"]
}
LEGACY_STICKER_GROUPS: tuple[tuple[str, tuple[str, ...]], ...] = tuple(
    (group["key"], tuple(item["hexcode"] for item in group["stickers"]))
    for group in _assets["stickers"]["groups"]
)
SHAPES: tuple[str, ...] = tuple(_d2["shapes"])
STICKER_GROUPS: tuple[tuple[str, tuple[str, ...]], ...] = tuple(
    (key, tuple(ids)) for key, ids in _d2["sticker_groups"].items()
)
STICKERS = tuple(code for _, codes in STICKER_GROUPS for code in codes)
# Stamps are a catalog of their own: names of pixelarticons icons, which the client draws in colour.
STAMPS = ("heart", "star", "smile", "sparkles", "sun", "coffee", "music", "gift")

PAPER_KEYS = frozenset(swatch.key for swatch in PAPERS)
INK_KEYS = frozenset(swatch.key for swatch in INKS)
FONT_KEYS = frozenset(FONTS)
STAMP_KEYS = frozenset(STAMPS)
# Older clients and stored notes keep their original identifiers.
SHAPE_KEYS = frozenset(SHAPES).union(LEGACY_SHAPE_ICONS)
STICKER_IDS = frozenset(STICKERS).union(
    sticker for _, ids in LEGACY_STICKER_GROUPS for sticker in ids
)
