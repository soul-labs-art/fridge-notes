from datetime import UTC, datetime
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
from app.infrastructure.share_images import RendererUnavailable

router = APIRouter(
    prefix="/api/fridges/{slug}/share",
    tags=["share"],
    dependencies=[Depends(dependencies.valid_slug)],
)

FORMAT_SIZE = {"story": (1080, 1920), "square": (1080, 1080), "wide": (1200, 630)}
Format = Literal["story", "square", "wide"]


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
    return NotesOut(at=view.at, notes=[NoteOut.from_note(item) for item in view.notes])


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
) -> Metadata:
    view = await read(use_case, slug, *target(at, note))
    origin = request.app.state.public_origin
    query = {"note": str(note)} if note is not None else {"at": view.at.isoformat()}
    link = f"/n/{note}" if note is not None else "/?" + urlencode(query)
    response.headers["Cache-Control"] = "no-store"
    return Metadata(
        title="A note from the fridge" if note is not None else "A moment on the fridge",
        description="fridge-notes · Made with love from an internet bench",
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
    at: Annotated[str | None, Query()] = None,
    note: Annotated[UUID | None, Query()] = None,
) -> Response:
    instant, note_id = target(at, note)

    async def ids() -> tuple[UUID, ...]:
        view = await read(use_case, slug, instant, note_id)
        return tuple(item.id for item in view.notes)

    query = {"note": str(note_id)} if note_id else {"at": instant.isoformat() if instant else ""}
    path = urlencode({"slug": slug, "format": format, **query})
    try:
        png = await request.app.state.share_images.image(path, identity.hash(client_ip), ids)
    except RendererUnavailable:
        raise ApiError(503, "share_unavailable") from None
    return Response(png, media_type="image/png", headers={"Cache-Control": "no-store"})
