from fastapi import APIRouter

from app.api.schemas import CatalogOut, LimitsOut, StickerGroupOut, SwatchOut
from app.domain import catalog

router = APIRouter(prefix="/api", tags=["catalog"])


@router.get("/catalog")
async def get_catalog() -> CatalogOut:
    return CatalogOut(
        papers=[SwatchOut(key=s.key, color=s.color) for s in catalog.PAPERS],
        inks=[SwatchOut(key=s.key, color=s.color) for s in catalog.INKS],
        fonts=list(catalog.FONTS),
        paper_shapes=list(catalog.PAPER_SHAPES),
        shapes=list(catalog.SHAPES),
        stickers=list(catalog.STICKERS),
        sticker_groups=[
            StickerGroupOut(key=key, stickers=list(stickers))
            for key, stickers in catalog.STICKER_GROUPS
        ],
        stamps=list(catalog.STAMPS),
        limits=LimitsOut(
            text_max=catalog.TEXT_MAX,
            strokes_max=catalog.STROKES_MAX,
            points_max=catalog.POINTS_MAX,
            stickers_max=catalog.STICKERS_MAX,
            rotation_max=catalog.ROTATION_MAX,
        ),
    )
