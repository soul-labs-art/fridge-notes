"""Dev only: pin example notes of every age on the local fridge, to see how notes age.

    docker compose exec api python -m scripts.seed_ageing_examples          # seed (again: replace)
    docker compose exec api python -m scripts.seed_ageing_examples --clear  # remove the examples

The notes are backdated across the 7-day life of a note. They carry a fixed sentinel `author_hash`
(no visitor's HMAC can equal it), which is how `--clear` finds them and nothing else. The script
runs only against the compose `db` service unless `--yes-dev-db` says the database is a dev one.
"""

import argparse
import asyncio
import json
import sys
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import delete, select
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.schemas import NoteIn
from app.config import get_settings
from app.domain import catalog
from app.domain.entities import Note, NoteStatus, PaperShape
from app.infrastructure.models import NoteReportRow, NoteRow, NoteStampRow
from app.infrastructure.repositories import SqlAlchemyFridgeRepository, SqlAlchemyNoteRepository

FRIDGE_SLUG = "global"
COMPOSE_DB_HOST = "db"
# 24 bytes; a visitor's author_hash is an HMAC-SHA256 (32 bytes), so the two never collide.
SEED_AUTHOR_HASH = b"dev-seed:ageing-examples"

Sessions = async_sessionmaker[AsyncSession]


class SeedError(Exception):
    """The script stops without changing anything; the message says why."""


@dataclass(frozen=True)
class Example:
    age: timedelta
    shape: PaperShape
    text: str
    x: float  # the centre of the note on the door, 0..1
    y: float
    rotation: float
    sticker: bool = False
    drawing: bool = False


MINUTE = timedelta(minutes=1)
HOUR = timedelta(hours=1)
DAY = timedelta(days=1)

# Oldest last, in reading order across the door: four columns by three rows.
EXAMPLES = (
    Example(5 * MINUTE, PaperShape.SQUARE, "tengo 5 minutos", 0.17, 0.20, -3),
    Example(3 * HOUR, PaperShape.HEART, "tengo 3 horas", 0.39, 0.22, 4),
    Example(12 * HOUR, PaperShape.SQUARE, "tengo 12 horas", 0.62, 0.19, -5),
    Example(1 * DAY, PaperShape.FLOWER, "tengo 1 día", 0.84, 0.22, 6),
    Example(2 * DAY, PaperShape.SQUARE, "tengo 2 días", 0.16, 0.45, 5, sticker=True),
    Example(3 * DAY, PaperShape.STAR, "tengo 3 días", 0.38, 0.47, -4),
    Example(3.5 * DAY, PaperShape.SQUARE, "tengo 3 días y medio", 0.62, 0.44, 3, drawing=True),
    Example(4 * DAY, PaperShape.CLOUD, "tengo 4 días", 0.85, 0.47, -6),
    Example(5 * DAY, PaperShape.SQUARE, "tengo 5 días", 0.17, 0.71, -2, sticker=True, drawing=True),
    Example(6 * DAY, PaperShape.CIRCLE, "tengo 6 días", 0.39, 0.69, 7),
    Example(6.5 * DAY, PaperShape.SQUARE, "tengo 6 días y medio", 0.62, 0.72, -7),
    Example(6.9 * DAY, PaperShape.SQUARE, "tengo casi 7 días", 0.84, 0.70, 2),
)

# Where text sits on a paper: left, top and width as fractions of the canvas. The shaped papers
# only hold text inside their silhouette (the `safe` rectangles of frontend paperShapes.ts).
TEXT_BOX = {
    PaperShape.SQUARE: (0.08, 0.12, 0.84),
    PaperShape.HEART: (0.15, 0.275, 0.70),
    PaperShape.STAR: (0.255, 0.365, 0.49),
    PaperShape.FLOWER: (0.195, 0.285, 0.61),
    PaperShape.CLOUD: (0.22, 0.205, 0.62),
    PaperShape.CIRCLE: (0.125, 0.255, 0.75),
}


def refuse_unless_dev(database_url: str, yes_dev_db: bool) -> None:
    host = make_url(database_url).host
    if yes_dev_db or host == COMPOSE_DB_HOST:
        return
    raise SeedError(
        f"refusing to touch the database at host {host!r}: this script is for the local dev "
        f"database (host {COMPOSE_DB_HOST!r}). If this one is a dev database, pass --yes-dev-db."
    )


def _payload(index: int, example: Example) -> dict[str, Any]:
    ink = catalog.INKS[index * 5 % len(catalog.INKS)].key
    left, top, width = TEXT_BOX[example.shape]
    square = example.shape is PaperShape.SQUARE
    sticker_id = catalog.STICKERS[index * 11 % len(catalog.STICKERS)]
    wave = [[0.1 + 0.05 * step, 0.78 + (0.03 if step % 2 else -0.03)] for step in range(15)]
    return {
        "paper": catalog.PAPERS[index % len(catalog.PAPERS)].key,
        "paper_shape": example.shape.value,
        "x": example.x,
        "y": example.y,
        "rotation": example.rotation,
        "texts": [
            {
                "body": example.text,
                "x": left,
                "y": top,
                "rotation": 0,
                "color": ink,
                "font": catalog.FONTS[index % len(catalog.FONTS)],
                "size": 32 if square else 24,
                "width": width,
            }
        ],
        "drawing": {
            "strokes": [{"points": wave, "color": ink, "size": 6}] if example.drawing else [],
            "shapes": (
                [
                    {
                        "shape": catalog.SHAPES[index % len(catalog.SHAPES)],
                        "x": 0.2,
                        "y": 0.55,
                        "size": 0.14,
                        "rotation": 0,
                        "color": ink,
                    }
                ]
                if example.drawing and example.sticker
                else []
            ),
        },
        "stickers": (
            [{"id": sticker_id, "x": 0.82, "y": 0.6, "rotation": 0, "scale": 1.2}]
            if example.sticker
            else []
        ),
    }


def _notes(fridge_id: UUID, note_ttl: timedelta, now: datetime) -> list[Note]:
    notes = []
    for index, example in enumerate(EXAMPLES):
        # The same rules as a note pinned by a visitor; JSON because the schema is strict.
        note_in = NoteIn.model_validate_json(json.dumps(_payload(index, example)))
        command = note_in.to_command(FRIDGE_SLUG, client_ip="")
        created_at = now - example.age
        notes.append(
            Note(
                id=uuid4(),
                fridge_id=fridge_id,
                texts=command.texts,
                paper=command.paper,
                paper_shape=command.paper_shape,
                x=command.x,
                y=command.y,
                rotation=command.rotation,
                drawing=command.drawing,
                stickers=command.stickers,
                author_hash=SEED_AUTHOR_HASH,
                status=NoteStatus.VISIBLE,
                report_count=0,
                created_at=created_at,
                expires_at=created_at + note_ttl,
                fell_at=None,
            )
        )
    return notes


async def _delete_examples(session: AsyncSession, fridge_id: UUID) -> int:
    ours = select(NoteRow.id).where(
        NoteRow.fridge_id == fridge_id, NoteRow.author_hash == SEED_AUTHOR_HASH
    )
    # The stamps would go with the note (ON DELETE CASCADE); the reports have no cascade.
    await session.execute(delete(NoteStampRow).where(NoteStampRow.note_id.in_(ours)))
    await session.execute(delete(NoteReportRow).where(NoteReportRow.note_id.in_(ours)))
    removed = await session.scalars(
        delete(NoteRow)
        .where(NoteRow.fridge_id == fridge_id, NoteRow.author_hash == SEED_AUTHOR_HASH)
        .returning(NoteRow.id)
    )
    return len(removed.all())


async def seed(sessions: Sessions, slug: str = FRIDGE_SLUG) -> list[Note]:
    """Replace the example notes of a fridge with a fresh set, or change nothing."""
    async with sessions() as session:
        # The lock a pin takes, so no one pins between the capacity check and the insert.
        fridge = await SqlAlchemyFridgeRepository(session).get_by_slug_for_update(slug)
        if fridge is None:
            raise SeedError(f"fridge not found: {slug}")
        if fridge.note_ttl <= max(example.age for example in EXAMPLES):
            raise SeedError(f"the notes of fridge {slug} live {fridge.note_ttl}: too short")
        now = datetime.now(UTC)
        await _delete_examples(session, fridge.id)
        repository = SqlAlchemyNoteRepository(session)
        visible = await repository.count_visible(fridge.id, now)
        if visible + len(EXAMPLES) > fridge.capacity:
            raise SeedError(
                f"the fridge would overflow: {visible} notes on it plus {len(EXAMPLES)} examples "
                f"is more than its capacity of {fridge.capacity}. Nothing was changed."
            )
        added = [await repository.add(note) for note in _notes(fridge.id, fridge.note_ttl, now)]
        await session.commit()
    return added


async def clear(sessions: Sessions, slug: str = FRIDGE_SLUG) -> int:
    """Remove the example notes of a fridge, and only those; the number removed."""
    async with sessions() as session:
        fridge = await SqlAlchemyFridgeRepository(session).get_by_slug_for_update(slug)
        if fridge is None:
            raise SeedError(f"fridge not found: {slug}")
        removed = await _delete_examples(session, fridge.id)
        await session.commit()
    return removed


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m scripts.seed_ageing_examples",
        description="Dev only: put example notes of every age on the local global fridge.",
    )
    parser.add_argument(
        "--clear", action="store_true", help="remove the example notes instead of seeding them"
    )
    parser.add_argument(
        "--yes-dev-db",
        action="store_true",
        help="run although the database host is not the compose `db` service (dev databases only)",
    )
    return parser


async def run(argv: list[str], database_url: str) -> int:
    args = _parser().parse_args(argv)
    try:
        refuse_unless_dev(database_url, args.yes_dev_db)
        engine = create_async_engine(database_url)
        try:
            sessions = async_sessionmaker(engine, expire_on_commit=False)
            if args.clear:
                print(f"removed {await clear(sessions)} example notes")
            else:
                now = datetime.now(UTC)
                for note in await seed(sessions):
                    age = now - note.created_at
                    print(f"{note.created_at.isoformat()}  {age}  {note.paper_shape.value:7}")
                print(f"pinned {len(EXAMPLES)} example notes on the {FRIDGE_SLUG} fridge")
        finally:
            await engine.dispose()
    except SeedError as error:
        print(error, file=sys.stderr)
        return 1
    return 0


def main() -> None:
    url = get_settings().database_url.get_secret_value()
    raise SystemExit(asyncio.run(run(sys.argv[1:], url)))


if __name__ == "__main__":
    main()
