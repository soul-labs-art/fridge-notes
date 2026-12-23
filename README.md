# fridge-notes

A communal fridge of anonymous notes: anyone can walk in and pin a note, no account needed.
Backend: FastAPI + SQLAlchemy (async) + PostgreSQL. Frontend: React + TypeScript (Vite).

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) with Docker Compose v2
- [Node.js](https://nodejs.org/) 24 (only to run frontend tooling outside Docker)
- Optional: [uv](https://docs.astral.sh/uv/) for editor support or to update `backend/uv.lock`.
  Python itself is not required on the host; the backend always runs in a container.

## Getting started

```bash
cp env.example .env       # then replace every placeholder (IP_HASH_SECRET, POSTGRES_PASSWORD)
docker compose up --build
```

| Service | URL / port                              |
|---------|-----------------------------------------|
| web     | http://localhost:5173                   |
| api     | http://localhost:8000 (`GET /health`)   |
| db      | `localhost:5433` (container port 5432)  |

The api reports healthy once it answers `/health`; check with `docker compose ps` and wait for
`healthy` before calling it.

Stop with `docker compose down` (add `-v` to also delete the database volume).

## Backend (`backend/`)

Run everything inside the `api` container image:

```bash
docker compose run --rm --no-deps api pytest            # tests
docker compose run --rm --no-deps api ruff check .      # lint
docker compose run --rm --no-deps api ruff format --check .
docker compose run --rm --no-deps api mypy              # strict type check on app/
docker compose run --rm api alembic upgrade head        # migrations (needs the db service)
```

Layout: `app/domain` ← `app/application` ← `app/infrastructure` and `app/api`
(dependencies point inward). Configuration comes from environment variables
(`DATABASE_URL`, `IP_HASH_SECRET`, `CORS_ORIGINS`), see `app/config.py`.

To change dependencies edit `backend/pyproject.toml` and refresh the lock file with `uv lock`
inside `backend/`, then rebuild the image.

## API

Errors share one envelope: `{"error":{"code":"<snake_case>","field":"<json path>"}}`
(`field` only when a request field is at fault). The frontend translates the codes.

| Endpoint | Result |
|----------|--------|
| `GET /api/catalog` | Allowed paper/ink/font/shape/sticker keys and the limits (`text_max` 280, `strokes_max` 64, `points_max` 2000, `stickers_max` 12, `rotation_max` 12). The backend is the single source of truth. |
| `GET /api/fridges/{slug}` | `{slug, name, capacity, note_ttl_seconds, visible_count}`; `404 fridge_not_found` for an unknown fridge. |
| `GET /api/fridges/{slug}/notes` | `{at, notes}`: the current view (visible, not expired) ordered by z ascending. `?at=` (time travel) is not implemented yet and answers `422 invalid_note` with field `at`. |
| `POST /api/fridges/{slug}/notes` | Pins a note and answers `201` with the note (`id`, `z`, `created_at`, `expires_at`, `like_count`, `liked` plus the payload). When the fridge is over capacity the oldest visible notes fall. |

A pinned note is `{paper, paper_shape, x, y, rotation, text, drawing, stickers}`. Positions on the
door and inside the note are normalised 0–1; `rotation` is −12…12; `text` is `{body, x, y, color,
font}` or `null` (body 1–280 characters, plain text); `drawing` is `{strokes: [{points: [[x, y], …],
color}], shapes: [{shape, x, y, size, rotation, color}]}`; `stickers` is `[{id, x, y, rotation,
scale}]` (at most 12, `id` an OpenMoji hexcode from the catalog). A note must carry text, a stroke,
a shape or a sticker. An invalid note answers `422 invalid_note` with the offending `field` (for
example `text.body` or `stickers`) and stores nothing; an empty note reports `text`.

The full HTTP/WebSocket contract (later endpoints included) is Log entry L39 in
`odd/tasks/fridge-notes.md`.

## Frontend (`frontend/`)

```bash
cd frontend
npm install
npm run dev        # dev server on :5173 (docker compose already runs it)
npm run lint       # ESLint
npm test           # Vitest
npm run build      # type check + production build
```

## Configuration

Copy `env.example` to `.env`. It only contains placeholders; never commit real secrets.
`IP_HASH_SECRET` is the key used to HMAC-hash client IPs, so no raw IP is ever stored. It must be at least 16 characters; generate a real value with
`python -c "import secrets; print(secrets.token_urlsafe(32))"`.
