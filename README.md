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
(`field` only when a request field is at fault). The frontend translates the codes. Codes: `invalid_note`
(422), `fridge_not_found` and `note_not_found` (404), `rate_limited` (429), `text_rejected` (422) and
`payload_too_large` (413: a pin whose request body exceeds 64 KiB, refused before it is parsed).

| Endpoint | Result |
|----------|--------|
| `GET /api/catalog` | Allowed paper/ink/font/shape/sticker keys and the limits (`text_max` 280, `strokes_max` 64, `points_max` 2000, `stickers_max` 12, `rotation_max` 12). The backend is the single source of truth. |
| `GET /api/fridges/{slug}` | `{slug, name, capacity, note_ttl_seconds, visible_count}`; `404 fridge_not_found` for an unknown fridge. |
| `GET /api/fridges/{slug}/notes` | `{at, notes}`: the current view (visible, not expired) ordered by z ascending. `?at=` (time travel) is not implemented yet and answers `422 invalid_note` with field `at`. |
| `POST /api/fridges/{slug}/notes` | Pins a note and answers `201` with the note (`id`, `z`, `created_at`, `expires_at`, `like_count`, `liked` plus the payload). When the fridge is over capacity the oldest visible notes fall. Subject to the rate limit and the text filter below; a body over 64 KiB answers `413 payload_too_large`. |
| `POST /api/fridges/{slug}/notes/{id}/reports` | Reports a note (no body) and answers `202 {"hidden": bool}`. See Moderation below. |
| `GET /ws/fridges/{slug}` (WebSocket) | Live notes, presence and ghost cursors. See Realtime below. |

A pinned note is `{paper, paper_shape, x, y, rotation, text, drawing, stickers}`. Positions on the
door and inside the note are normalised 0–1; `rotation` is −12…12; `text` is `{body, x, y, color,
font}` or `null` (body 1–280 characters, plain text); `drawing` is `{strokes: [{points: [[x, y], …],
color}], shapes: [{shape, x, y, size, rotation, color}]}`; `stickers` is `[{id, x, y, rotation,
scale}]` (at most 12, `id` an OpenMoji hexcode from the catalog). A note must carry text, a stroke,
a shape or a sticker. An invalid note answers `422 invalid_note` with the offending `field` (for
example `text.body` or `stickers`) and stores nothing; an empty note reports `text`. The body takes
exactly these keys and types: an unknown key (at any depth, e.g. `author_hash`) or a value of the
wrong type (`"x": "0.5"`) is also `422 invalid_note` with its dotted `field`. `text.body` may not contain
U+0000 and may not be only whitespace (`422 invalid_note`, field `text.body`); the body of a pin is
capped at 64 KiB (`413 payload_too_large`, see above). Both store nothing.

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
`hidden`, `notes.report_count` is updated and `note.hidden` `{id}` is announced to every socket of the fridge,
on commit (see Realtime). Hidden notes appear in no view. Reporting a hidden, fallen or expired note (or an id that
is not a note of that fridge) answers `404 note_not_found`; an unknown fridge answers
`404 fridge_not_found`. Reports never change the note's content. Reports of one fridge take the fridge
row lock, so concurrent reports hide a note exactly once and the report limit cannot be raced.
Migration `0002` adds `note_reports`, `fridges.report_threshold` and the two indexes behind the
limits; downgrading it drops the stored reports.

The full HTTP/WebSocket contract (later endpoints included) is Log entry L39 in
`odd/tasks/fridge-notes.md`.

## Realtime: WebSocket, presence and ghost cursors

`GET /ws/fridges/{slug}` (WebSocket; the Vite dev proxy forwards `/ws`) keeps a visitor in the
fridge. Several uvicorn workers can serve it: every event and signal crosses workers through
PostgreSQL `LISTEN/NOTIFY`, so a socket hears the whole fridge whichever worker it landed on.

**Server → client** (JSON text frames):

| Message | When |
|---------|------|
| `{"type":"presence","count":n}` | On connect, then whenever the count changes. |
| `{"type":"note.pinned","note":{…}}` | A note was pinned; `note` is exactly the `Note` of `GET …/notes`. |
| `{"type":"note.fallen","id","fell_at","reason":"capacity"}` | The oldest note fell because the fridge was full. Always after the `note.pinned` of the note that made it fall. Expiry falls are never sent: clients schedule them from `expires_at`. |
| `{"type":"note.hidden","id"}` | A note reached the report threshold. |
| `{"type":"cursors","cursors":[{"id","x","y"}]}` | Other visitors' ghost cursors (never your own). |

**Client → server:** only `{"type":"cursor","x":0..1,"y":0..1}` (fridge-normalised, exactly those
keys, numbers). Frames over 1 KiB, binary frames and anything that is not a valid cursor close
*that* socket (other sockets are unaffected). The server drops cursor updates beyond 15 per second
per socket without telling the client.

**Close codes:**

| Code | Meaning |
|------|---------|
| `4400` | Malformed message (not JSON, unknown type, missing/extra key, x or y not a number in 0–1). |
| `4403` | `Origin` not allowed. Sent before the handshake completes, so a real server answers HTTP 403. |
| `4404` | Unknown fridge (the socket is accepted first so that browsers can read the code). |
| `1003` | Binary frame. |
| `1009` | Frame over 1 KiB. uvicorn buffers a whole message before the app sees it; start it with `--ws-max-size 1024` to cut that off earlier too. |
| `1012` | This worker lost its database listener. Events may have been missed: reconnect and reload the fridge (`GET …/notes`). |
| `1013` | The client reads slower than events arrive (256 queued messages); reconnect and reload. |

**Origins.** A browser's `Origin` must be one of `CORS_ORIGINS`, or the page's own origin (same
`Host`). A client that sends no `Origin` is not a browser page and is accepted.

**Events are announced by the transaction that made them.** `PinNote` and `ReportNote` emit
`pg_notify` inside their own transaction (and, for pins, under the fridge row lock), so PostgreSQL
delivers a notification only when that transaction commits, in commit order, and never for
rolled-back work. A NOTIFY payload is limited to 8000 bytes, so events travel compact (type, fridge
id, note id, `fell_at`); each worker loads the full note once when it receives `note.pinned`, then
fans it out. Each worker keeps one dedicated listener connection (`application_name`
`fridge-notes-listener`), handles notifications one at a time in arrival order, and reconnects with
backoff (0.5 s doubling to 10 s) when it drops, logging every failure.

**Presence** is the number of open sockets on the fridge across all workers. Each worker announces
its own count when it changes and repeats it every 5 s; the others keep what they last heard for 15 s,
so the count of a crashed worker disappears by itself. A worker that starts asks the others for
their counts instead of waiting for the next heartbeat. Counts are eventually consistent: a socket
can see a count that is a moment behind.

**Ghost cursors** are ephemeral: nothing is stored. A cursor `id` is random per connection (16 hex
characters), never derived from the IP or its hash, so reconnecting gives a new one. Each worker
collects the latest position of its sockets for ~100 ms and sends them in one NOTIFY (at most 100 cursors
each), every worker
relays it to its sockets minus their own cursor. Positions are rounded to 4 decimals (which also keeps a
batch of 100 cursors far below the NOTIFY limit). A departed visitor's cursor simply stops being
sent, so **clients must expire cursors they have not heard of for about 3 s**.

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
