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
(`DATABASE_URL`, `IP_HASH_SECRET`, `CORS_ORIGINS`, `TRUSTED_PROXY_HOPS` and the abuse limits below),
see `app/config.py`.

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
| `POST /api/fridges/{slug}/notes` | Pins a note and answers `201` with the note (`id`, `z`, `created_at`, `expires_at`, `like_count`, `liked` plus the payload). When the fridge is over capacity the oldest visible notes fall. Subject to the rate limit and the text filter below. |
| `POST /api/fridges/{slug}/notes/{id}/reports` | Reports a note (no body) and answers `202 {"hidden": bool}`. See Moderation below. |

A pinned note is `{paper, paper_shape, x, y, rotation, text, drawing, stickers}`. Positions on the
door and inside the note are normalised 0–1; `rotation` is −12…12; `text` is `{body, x, y, color,
font}` or `null` (body 1–280 characters, plain text); `drawing` is `{strokes: [{points: [[x, y], …],
color}], shapes: [{shape, x, y, size, rotation, color}]}`; `stickers` is `[{id, x, y, rotation,
scale}]` (at most 12, `id` an OpenMoji hexcode from the catalog). A note must carry text, a stroke,
a shape or a sticker. An invalid note answers `422 invalid_note` with the offending `field` (for
example `text.body` or `stickers`) and stores nothing; an empty note reports `text`. The body takes
exactly these keys and types: an unknown key (at any depth, e.g. `author_hash`) or a value of the
wrong type (`"x": "0.5"`) is also `422 invalid_note` with its dotted `field`.

### Moderation: visitor identity, rate limits, text filter, reports

**Visitor identity.** Visitors are pseudonymous: the client IP is turned into
`HMAC-SHA256(IP_HASH_SECRET, ip)` and only that hash is stored (`notes.author_hash`,
`note_reports.reporter_hash`); raw IPs are never stored or logged. The IP is the socket peer.
`X-Forwarded-For` is honoured only when `TRUSTED_PROXY_HOPS` is greater than 0: the client is then the
entry that many positions from the right (each trusted proxy appends the address it saw; entries
further left are client-controlled and ignored). With fewer entries than hops, or an entry that is
not an IP address, the socket peer is used. Leave it at `0` unless the api really sits behind that
many proxies. The Vite dev proxy forwards `X-Forwarded-For`, so the `api` service in
`docker-compose.yml` needs `TRUSTED_PROXY_HOPS: "1"`.

**Rate limits** (per visitor hash and fridge; env-overridable):

| Action | Default | Setting |
|--------|---------|---------|
| Pin a note | 1 per 30 s | `NOTE_INTERVAL_SECONDS` |
| Pin a note | 10 per hour | `NOTES_PER_HOUR` |
| Report a note | 20 per hour | `REPORTS_PER_HOUR` |

There are no in-memory counters, so any number of workers agree: the limit is computed from the
stored notes (every status counts) and reports, inside the same transaction that holds the fridge row
lock, so concurrent requests cannot slip past it. A request over the limit stores nothing and
answers `429` with a `Retry-After` header and `{"error":{"code":"rate_limited","retry_after":<seconds>}}`.

**Text filter.** `text.body` goes through a small local es/en word list of slurs and obvious abuse
(`app/infrastructure/text_filter.py`, documented there). Matching ignores case and accents, undoes
`0→o 1→i 3→e 4→a 5→s @→a`, allows stretched letters (`puuuta`) and only matches whole words, so
"Scunthorpe" or "computo" pass. A rejected note answers `422 {"error":{"code":"text_rejected"}}` and
stores nothing. It is a best-effort first line next to reports, not a guarantee.

**Reports.** `POST /api/fridges/{slug}/notes/{id}/reports` takes no body. One report counts per visitor
and note: repeating it answers `202` with the current state and counts nothing. When the distinct
reports reach the fridge's `report_threshold` (column on `fridges`, default 3) the note becomes
`hidden`, `notes.report_count` is updated and `note.hidden` `{id}` is published on the event bus after
the commit. Hidden notes appear in no view. Reporting a hidden, fallen or expired note (or an id that
is not a note of that fridge) answers `404 note_not_found`; an unknown fridge answers
`404 fridge_not_found`. Reports never change the note's content. Reports of one fridge take the fridge
row lock, so concurrent reports hide a note exactly once and the report limit cannot be raced.
Migration `0002` adds `note_reports`, `fridges.report_threshold` and the two indexes behind the
limits; downgrading it drops the stored reports.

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
`python -c "import secrets; print(secrets.token_urlsafe(32))"`. Changing it makes every visitor look
new, which resets the rate limits and lets earlier reporters report again.

| Variable | Default | Meaning |
|----------|---------|---------|
| `TRUSTED_PROXY_HOPS` | `0` | Trusted reverse proxies in front of the api; above 0, `X-Forwarded-For` is read (see Moderation). `docker-compose.yml` must pass it to the `api` service (`"1"` behind the Vite dev proxy). |
| `NOTE_INTERVAL_SECONDS` | `30` | Minimum seconds between two notes of one visitor. |
| `NOTES_PER_HOUR` | `10` | Notes per visitor per hour. |
| `REPORTS_PER_HOUR` | `20` | Reports per visitor per hour. |
