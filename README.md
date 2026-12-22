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
