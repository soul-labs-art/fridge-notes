from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal
from urllib.parse import urlencode
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel

from app.api import dependencies
from app.api.errors import ApiError
from app.api.fridges import _parse_at
from app.api.schemas import NoteOut, NotesOut
from app.application.get_share import GetShare, ShareView
from app.domain.errors import FutureInstantError
from app.infrastructure.share_images import CardContents, RendererUnavailable

router = APIRouter(
    prefix="/api/fridges/{slug}/share",
    tags=["share"],
    dependencies=[Depends(dependencies.valid_slug)],
)

FORMAT_SIZE = {"story": (1080, 1920), "square": (1080, 1080), "wide": (1200, 630)}
# An instant this recent is the live one the share button asked for, not a chosen past moment.
LIVE_WINDOW = timedelta(minutes=2)
Format = Literal["story", "square", "wide"]
ImageType = Literal["png", "jpeg"]
SHARE_TEXT = {
    "es": (
        "Una nota en la heladera · fridge-notes",
        "Un momento en la heladera · fridge-notes",
        "Hecho con amor desde un banco del internet",
    ),
    "en": (
        "A note on the fridge · fridge-notes",
        "A moment on the fridge · fridge-notes",
        "Made with love from an internet bench",
    ),
}


def share_language(lang: str | None, accept_language: str = "") -> str:
    if lang is not None and lang.lower() in SHARE_TEXT:
        return lang.lower()
    preferred = "es"
    best = 0.0
    for value in accept_language.split(","):
        tag, *parameters = value.lower().split(";")
        locale = tag.strip().split("-", 1)[0]
        if locale not in SHARE_TEXT:
            continue
        try:
            weight = float(
                next(
                    (part.strip()[2:] for part in parameters if part.strip().startswith("q=")), "1"
                )
            )
        except ValueError:
            continue
        if best < weight <= 1:
            preferred, best = locale, weight
    return preferred


def get_share(uow_factory: dependencies.UowFactory) -> GetShare:
    return GetShare(uow_factory)


UseCase = Annotated[GetShare, Depends(get_share)]


def target(at: str | None, note: UUID | None) -> tuple[datetime | None, UUID | None]:
    if (at is None) == (note is None):
        raise ApiError(422, "invalid_note", field="at")
    return (None if at is None else _parse_at(at)), note


async def read(use_case: GetShare, slug: str, at: datetime | None, note: UUID | None) -> ShareView:
    try:
        return await use_case.execute(slug, at, note)
    except FutureInstantError:
        raise ApiError(422, "invalid_note", field="at") from None


@router.get("/instant")
async def get_instant(response: Response) -> dict[str, datetime]:
    response.headers["Cache-Control"] = "no-store"
    return {"at": datetime.now(UTC)}


@router.get("/view")
async def get_view(
    slug: str,
    response: Response,
    use_case: UseCase,
    at: Annotated[str | None, Query()] = None,
    note: Annotated[UUID | None, Query()] = None,
) -> NotesOut:
    view = await read(use_case, slug, *target(at, note))
    response.headers["Cache-Control"] = "no-store"
    return NotesOut(
        at=view.at, notes=[NoteOut.from_note(item, view.stamps.get(item.id)) for item in view.notes]
    )


class Metadata(BaseModel):
    title: str
    description: str
    url: str
    image: str
    width: int
    height: int


@router.get("/metadata")
async def get_metadata(
    slug: str,
    request: Request,
    response: Response,
    use_case: UseCase,
    at: Annotated[str | None, Query()] = None,
    note: Annotated[UUID | None, Query()] = None,
    lang: Annotated[str | None, Query()] = None,
) -> Metadata:
    view = await read(use_case, slug, *target(at, note))
    origin = request.app.state.public_origin
    query = {"note": str(note)} if note is not None else {"at": view.at.isoformat()}
    link = f"/n/{note}" if note is not None else "/?" + urlencode(query)
    language = share_language(lang, request.headers.get("accept-language", ""))
    note_title, fridge_title, description = SHARE_TEXT[language]
    response.headers["Cache-Control"] = "no-store"
    return Metadata(
        title=note_title if note is not None else fridge_title,
        description=description,
        url=origin + link,
        image=f"{origin}/api/fridges/{slug}/share/image?" + urlencode({**query, "format": "wide"}),
        width=FORMAT_SIZE["wide"][0],
        height=FORMAT_SIZE["wide"][1],
    )


@router.get("/image")
async def get_image(
    slug: str,
    request: Request,
    use_case: UseCase,
    identity: dependencies.Identity,
    client_ip: Annotated[str, Depends(dependencies.visitor_ip)],
    format: Format = "wide",
    image_type: Annotated[ImageType, Query(alias="type")] = "png",
    at: Annotated[str | None, Query()] = None,
    note: Annotated[UUID | None, Query()] = None,
    lang: Annotated[str | None, Query()] = None,
) -> Response:
    instant, note_id = target(at, note)

    async def contents() -> CardContents:
        view = await read(use_case, slug, instant, note_id)
        return tuple(
            (item.id, view.stamps[item.id].shown if item.id in view.stamps else ())
            for item in view.notes
        )

    query = {"note": str(note_id)} if note_id else {"at": instant.isoformat() if instant else ""}
    language = share_language(lang, request.headers.get("accept-language", ""))
    path = urlencode(
        {"slug": slug, "format": format, "type": image_type, "lang": language, **query}
    )
    # Every click takes a new live instant, so the cache is keyed on its minute: clicks within a
    # minute reuse the image while the content check still redraws it if anything changed.
    key = path
    if instant is not None and timedelta(0) <= datetime.now(UTC) - instant < LIVE_WINDOW:
        key = urlencode(
            {
                "slug": slug,
                "format": format,
                "type": image_type,
                "lang": language,
                "at": instant.replace(second=0, microsecond=0).isoformat(),
            }
        )
    # The age shown on a single note can change even with the same content and stamps.
    max_age = 60 if note_id is not None else float("inf")
    try:
        image = await request.app.state.share_images.image(
            path, identity.hash(client_ip), contents, max_age=max_age, key=key
        )
    except RendererUnavailable:
        raise ApiError(503, "share_unavailable") from None
    return Response(image, media_type=f"image/{image_type}", headers={"Cache-Control": "no-store"})
