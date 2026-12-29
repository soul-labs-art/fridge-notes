# fridge-notes

**Live: [fridge-notes.soul-labs.art](https://fridge-notes.soul-labs.art)** · [About this fridge](https://fridge-notes.soul-labs.art/about)

A communal fridge of anonymous notes: anyone can walk in and pin a note, no account needed.
Backend: FastAPI + SQLAlchemy (async) + PostgreSQL. Frontend: React + TypeScript (Vite).

[Guía de funcionamiento, contratos y créditos en español](docs/flujo.md)

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) with Docker Compose v2
- [Node.js](https://nodejs.org/) 24 (only to run frontend tooling outside Docker)
- Optional: [uv](https://docs.astral.sh/uv/) for editor support or to update `backend/uv.lock`.
  Python itself is not required on the host; the backend always runs in a container.

## Getting started

```bash
cp env.example .env       # then replace every placeholder (IP_HASH_SECRET, POSTGRES_PASSWORD)
docker compose up --build -d --wait
```

| Service | URL / port                              |
|---------|-----------------------------------------|
| web     | http://localhost:5173                   |
| api     | not published (internal to Compose; reached via `/api` on the web URL) |
| db      | `localhost:5433` (container port 5432)  |
| renderer | internal Chromium service for share cards |

The API runs `alembic upgrade head` at startup and reports healthy once it answers `/health`. Check with
`docker compose ps` and wait for `healthy` before calling it. The API is not published on a host port because it trusts the Vite dev
proxy's `X-Forwarded-For` hop: call it through `http://localhost:5173/api/...` or with
`docker compose exec api ...`.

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

### Example notes for ageing

Dev only. To see how notes age, put twelve example notes of different ages (5 minutes to 6.9 days old,
square and shaped papers, some with stickers or drawings) on the local `global` fridge:

```bash
docker compose exec api python -m scripts.seed_ageing_examples          # seed; running it again replaces them
docker compose exec api python -m scripts.seed_ageing_examples --clear  # remove them
```

The notes are backdated (`created_at`, with `expires_at` one `note_ttl` later) and carry a fixed sentinel
`author_hash`, so `--clear` removes only them. It refuses to run unless the database host is the compose `db`
service, or `--yes-dev-db` says the database is a dev one, and it stops instead of evicting real notes when
the fridge has no room for twelve more. Open tabs show the examples after a reload. The retention scrub
nulls the sentinel 30 days after a note's `created_at`; clear them before that.

## API

Errors share one envelope: `{"error":{"code":"<snake_case>","field":"<json path>"}}`
(`field` only when a request field is at fault; for the history endpoints it is the query parameter, `at`
or `month`). The frontend translates the codes. Codes: `invalid_note`
(422), `fridge_not_found` and `note_not_found` (404), `rate_limited` (429), `text_rejected` (422) and
`payload_too_large` (413: a pin whose request body exceeds 64 KiB, refused before it is parsed).

| Endpoint | Result |
|----------|--------|
| `GET /api/catalog` | Allowed paper/ink/font/shape/sticker keys, the `stamps` keys (pixelarticons names) and the limits (`text_max` 280, `strokes_max` 64, `points_max` 2000, `stickers_max` 12, `rotation_max` 12). The backend is the single source of truth. |
| `GET /api/fridges/{slug}` | `{slug, name, capacity, note_ttl_seconds, visible_count}`; `404 fridge_not_found` for an unknown fridge. |
| `GET /api/fridges/{slug}/notes` | `{at, notes}`: the current view (visible, not expired) ordered by z ascending. With `?at=<ISO-8601 with time zone>` it is the fridge as it was at that instant (see History below); `at` is then echoed in UTC. |
| `GET /api/fridges/{slug}/calendar?month=YYYY-MM` | `{days:[{date, note_count, visitors}]}`: every day of the month up to today in the optional `tz` zone (see History below). |
| `GET /api/fridges/{slug}/visitors?date=YYYY-MM-DD` | `{date, count}`: the distinct visitors on that day in the optional `tz` zone; without `date` or `at`, the lifetime total. |
| `POST /api/fridges/{slug}/notes` | Pins a note and answers `201` with the note (`id`, `z`, `created_at`, `expires_at`, `stamps`, `my_stamp` plus the payload). When the fridge is over capacity the oldest visible notes fall. Subject to the rate limit and the text filter below; a body over 64 KiB answers `413 payload_too_large`. |
| `PUT /api/fridges/{slug}/notes/{id}/stamp` | Places or moves the visitor's stamp `{stamp, x, y}` on a note and answers `200 {stamps, my_stamp}`. See Stamps below. |
| `DELETE /api/fridges/{slug}/notes/{id}/stamp` | Takes the visitor's stamp off and answers `200 {stamps, my_stamp: null}`. |
| `POST /api/fridges/{slug}/notes/{id}/reports` | Reports a note (no body) and answers `202 {"hidden": bool}`. See Moderation below. |
| `GET /ws/fridges/{slug}` (WebSocket) | Live notes, presence and ghost cursors. See Realtime below. |

A pinned note is `{paper, paper_shape, x, y, rotation, texts, drawing, stickers}`. Positions on the
door and inside the note are normalised 0–1; `rotation` is −12…12. `texts` is a list of text boxes,
`[{body, x, y, rotation, color, font, size}]`: at most 6; each `body` is 1–280 characters of plain text and all
the bodies of a note together are at most 280; `x`/`y` are 0–1 inside the note; `rotation` is the box's
angle in degrees, −180…180 (required, a float); `color` and `font` come from the catalog; `size` is optional,
16 to 48 canvas pixels (omitting it uses the standard size). `texts` may be empty when the note carries a
stroke, a shape or a sticker. An optional `width` (0.2 to 1 of the note width) controls line wrapping
independently of font size. Text saved without `width` wraps at the edge of the writable area.
Every body goes through the text filter: one rejected body rejects the note
(`422 text_rejected`, nothing stored). The single `text` object of earlier versions is gone: sending a `text`
key is an unknown key (`422`, field `text`). `drawing` is `{strokes: [{points: [[x, y], …], color}], shapes:
[{shape, x, y, size, rotation, color}]}`. A stroke may include a brush `size` of 3, 6 or 10.
Omitting either size uses the standard rendering. `stickers` is `[{id, x, y, rotation,
scale}]` (at most 12). The catalog advertises the current Icons D2 sticker and shape IDs; legacy OpenMoji
stickers and Oreo Doodle shapes remain valid. A note must carry text, a stroke, a shape or a sticker
(`texts`, `drawing` and `stickers` are always present, possibly empty). An invalid note
answers `422 invalid_note` with the offending `field` (for example `texts[1].body`, `texts[0].rotation` or
`stickers`) and stores nothing; `texts` itself is the field when there are more than 6 boxes, the bodies add up
to more than 280 characters, or the note carries nothing at all. The body takes
exactly these keys and types: an unknown key (at any depth, e.g. `author_hash`, or inside a box) or a value
of the wrong type (`"x": "0.5"`) is also `422 invalid_note` with its dotted `field`. A text `body` may not
contain U+0000 and may not be only whitespace or invisible format characters such as U+200B, U+200C,
U+200D, U+2060 or U+FEFF (`422 invalid_note`, field `texts[i].body`); text that shows anything else is
accepted, invisible characters included; the body of a pin is capped at 64 KiB (`413 payload_too_large`, see
above). Both store nothing.

Every place that shows a note — the pin response, `GET …/notes` (current and `?at=`), the WebSocket
`note.pinned` message and the share renders — exposes `texts` and never `text`. Migration `0007` rewrites
the stored notes in place: each old `text` object becomes a one-box `texts` array with `rotation` 0 (no text
becomes `[]`), so old notes keep rendering. **Its downgrade is lossy**: it keeps only the first box of each
note as `text` (without `rotation`) and discards every other box; back up before downgrading a database
with multi-box notes.

### Moderation: visitor identity, rate limits, text filter, reports

**Visitor identity.** Visitors are pseudonymous: the client IP is turned into
`HMAC-SHA256(IP_HASH_SECRET, ip)` and only that hash is stored (`notes.author_hash`,
`note_reports.reporter_hash`); raw IPs are never stored or logged. The IP is the socket peer.
`X-Forwarded-For` is honoured only when `TRUSTED_PROXY_HOPS` is greater than 0: the client is then the
entry that many positions from the right (each trusted proxy appends the address it saw; entries
further left are client-controlled and ignored). With fewer entries than hops, or an entry that is
not an IP address, the socket peer is used. Leave it at `0` unless the api really sits behind that
many proxies. The Vite dev proxy forwards `X-Forwarded-For`, so the `api` service in
`docker-compose.yml` sets `TRUSTED_PROXY_HOPS: "1"`.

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

**Text filter.** Every `texts[i].body` goes through a small local es/en word list of slurs and obvious abuse
(`app/infrastructure/text_filter.py`, documented there). Matching ignores case and accents, undoes
`0→o 1→i 3→e 4→a 5→s @→a`, allows stretched letters (`puuuta`) and only matches whole words, so
"Scunthorpe" or "computo" pass. A rejected note answers `422 {"error":{"code":"text_rejected"}}` and
stores nothing. It is a best-effort first line next to reports, not a guarantee.

**Reports.** `POST /api/fridges/{slug}/notes/{id}/reports` takes no body. One report counts per visitor
and note: repeating it answers `202` with the current state and counts nothing (it is checked before the hourly report limit, so a visitor at the limit still gets `202` for a note they already reported; nothing is stored). When the distinct
reports reach the fridge's `report_threshold` (column on `fridges`, default 3) the note becomes
`hidden`, `notes.report_count` is updated and `note.hidden` `{id}` is announced to every socket of the fridge,
on commit (see Realtime). Hidden notes appear in no view. Reporting a hidden, fallen or expired note (or an id that
is not a note of that fridge, including one that is no UUID) answers `404 note_not_found`; an unknown fridge answers
`404 fridge_not_found`, and the fridge is checked first, so a malformed id on an unknown fridge is `fridge_not_found`. Reports never change the note's content. Reports of one fridge take the fridge
row lock, so concurrent reports hide a note exactly once and the report limit cannot be raced.
Migration `0002` adds `note_reports`, `fridges.report_threshold` and the two indexes behind the
limits; downgrading it drops the stored reports.

**Fridge slugs.** A slug is `[a-z0-9-]{1,64}`. Any other value (a NUL, uppercase, spaces, non-ASCII, over 64 characters) names no fridge: every HTTP route answers `404 fridge_not_found` and the WebSocket closes with `4404`, without asking the database.

**Proxy headers.** Both container entry points disable uvicorn proxy headers, so uvicorn never rewrites the
client address from `X-Forwarded-For`: only the app's `TRUSTED_PROXY_HOPS` logic decides client identity.

**Text filter nicknames.** "Kike" is a common Spanish nickname and is not in the word list.

## History: time travel and calendar

In the page, memories are reached from the yellow clock on the taskbar. It is labelled "Memories" (icon only on
narrow screens), its accessible name and tooltip read "Memories · travel to another day", and it opens the
"Memories · Date/Time Properties" window.

Nothing is snapshotted: notes are immutable and never deleted, so the fridge at any instant is rebuilt from
the table (`created_at`, `fell_at`, `expires_at`, `status`).

`GET /api/fridges/{slug}/notes?at=<ISO-8601>` returns the fridge exactly as it was at instant T: notes with
`created_at ≤ T`, not fallen by then (`fell_at` null or `> T`), not expired by then (`expires_at > T`) and
**never hidden** (a note hidden by reports leaves every view, past ones too, retroactively). Same `Note`
shape and z order as the current view; the response `at` is T in UTC. An instant before the fridge existed
is an empty list. `at` must name its time zone (`Z` or an offset; encode `+` as `%2B` in a URL). A missing
zone, an unparsable value, an instant in the future (or one UTC cannot represent) answers
`422 {"error":{"code":"invalid_note","field":"at"}}` and changes nothing; so does any control character in
it (a NUL included: it would otherwise cut the value short). Validation of `at`, `month` and `date` comes
before the fridge lookup, so a bad value on an unknown fridge is `422`.

`GET /api/fridges/{slug}/calendar?month=YYYY-MM` returns `{"days":[{"date":"YYYY-MM-DD","note_count":n,"visitors":0}]}`
for every day of the month up to today (the whole month for past months, days 1..today for the
current one). Pass an IANA time zone as `tz`, for example `America/Bogota`, to use local day boundaries. The
frontend sends the viewer's zone. The default is UTC. `note_count` is the notes pinned that day and not hidden (fallen and expired notes count:
they were pinned that day). `visitors` is that day's visitor total (see Visitors below; `0` for a quiet day). A malformed month (anything but
`YYYY-MM`) or a future one answers `422 invalid_note` with field `month`; an unknown fridge, `404`.

Migration `0003` adds `ix_notes_fridge_status_expires_at (fridge_id, status, expires_at)` and
`ix_notes_fridge_created_at (fridge_id, created_at)`. Because notes are never deleted any more, expired
notes keep `status = 'visible'` forever, so the old `(fridge_id, status, created_at)` index could not bound
the current view. On a synthetic 500k-note table, `EXPLAIN ANALYZE`: current view 59.9 ms (bitmap scan of all
54k `visible` rows of the fridge) → 1.1 ms (950 rows); as-of 2 h ago 40.6 ms (sequential scan) → 24.1 ms;
calendar month 59.9 ms → 14.1 ms; as-of 200 days ago 58.8 ms → 51.7 ms. The last is bounded by design: without
an upper bound on a note's lifetime, old instants must read every note created before them.

## Visitors

The counter displays **lifetime visits per fridge**, with no cookies. A client contributes at most
one visit to the total per UTC day. A visit is a WebSocket
connect to `/ws/fridges/{slug}` (the page always opens one); a refused handshake or an unknown fridge counts
nothing. The browser sends an anonymous daily UUID in the `visitor` query parameter. The API stores only
its HMAC for visit deduplication, falling back to the client IP for older clients or unavailable storage.
Moderation and rate limits still use the trusted client IP.

Two tables (migration `0004`): `fridge_visits (fridge_id, day, visitor_hash)` with the hash of each visitor of
the day, and `fridge_visitor_totals (fridge_id, day, count)`. In one transaction a connect inserts its visit row
with `ON CONFLICT DO NOTHING` and, only if the row was new, increments the day's total (`ON CONFLICT DO UPDATE`),
so any number of simultaneous connects, on any number of workers, count each visitor once; the total's row lock
also serialises increments, so the announced counts only ever rise. A new UTC day starts at 0. **Totals are kept
forever**; the hash rows are deleted by the retention scrub (below) once their day is wholly older than
`RETENTION_DAYS`.

Migration `0005` adds `fridge_visit_lifetime_totals` for the live counter and `fridge_visit_times` for
historical queries. Each new visit updates both in the same transaction as the daily total. The
timeline stores only timestamps and counts, with no link to the client hash. Previously recorded
daily totals are credited at the end of that day (or at migration time for the current day), since
older data does not contain individual visit times.

**Live.** When a visit raises the lifetime total, `{"type":"visitors","date":"YYYY-MM-DD","count":n}` is announced
inside that transaction through `fridge_events` (so it reaches every socket of the fridge on every worker on
commit) and nothing is sent when the count did not change. A socket that connects is greeted with the current
`visitors` message right after `presence`. The cumulative count only rises, including across UTC midnight.

`GET /api/fridges/{slug}/visitors` answers `{"date","count"}` with the lifetime total. Add
`?at=<ISO-8601>` to count through that instant, including visits at the instant itself. The format and
future-time validation match the notes endpoint. The `?date=YYYY-MM-DD` form continues to return the
daily total used by the calendar. The optional `tz` sets the date boundaries and the response date. The
instants used by `at` stay absolute. Use only one filter at a time. Unknown fridges return `404`.

## Retention

Notes, visitor totals and the anonymous visit timeline are kept forever. A job started in the app lifespan,
once at startup and then every `RETENTION_SCRUB_INTERVAL_SECONDS` (default 3600), runs three idempotent statements
in one transaction:

- `notes.author_hash = NULL` for notes created more than `RETENTION_DAYS` (default 30) ago, whatever their status;
- `DELETE FROM note_reports` for reports made more than `RETENTION_DAYS` ago (their `reporter_hash` is an IP
  hash). `notes.report_count` and `status` stay as they are;
- `DELETE FROM fridge_visits` for days wholly older than `RETENTION_DAYS` (the visitor hashes; the day's total in
  `fridge_visitor_totals` stays).

Every worker runs the job, but the transaction first takes `pg_try_advisory_xact_lock`, so only one worker scrubs
at a time and the others skip that round (released automatically on commit, rollback or crash). Each run logs
its counts (`retention scrub: N author hashes cleared, M reports deleted`, then `retention scrub: K visitor hashes deleted`, or that it was skipped); a failing
run is logged with its traceback and retried at the next interval, it never stops the app. The rate limits read
only the last hour, so they are unaffected. Nulling a hash is irreversible. Keep `RETENTION_DAYS`
above the longest fridge `note_ttl`: a report is recounted from the rows that remain, so scrubbing the reports of a
note that can still be reported would lower its count.

The full HTTP/WebSocket contract (later endpoints included) is Log entry L39 in
`odd/tasks/fridge-notes.md`.

## Stamps and sharing

A note can carry small stamps, one per visitor, placed where the visitor clicked. The stamp is
one of `stamps` in `GET /api/catalog`, a catalog of its own whose keys are pixelarticons names
(`heart`, `star`, `smile`, `sparkles`, `sun`, `coffee`, `music`, `gift`).
`PUT /api/fridges/{slug}/notes/{id}/stamp` with `{stamp, x, y}` (`x` and `y` are 0–1 inside the
note) places it, and placing again moves or changes it. `DELETE` takes it off. Both return
`{stamps, my_stamp}`, are idempotent, work on today's fridge only (`?at=` answers
`409 past_view_read_only`) and answer `422 invalid_note` with the `field` for an unknown stamp or a
position outside 0–1. Changing a stamp counts against a personal limit of 60 per hour by default
(`STAMPS_PER_HOUR`; its former name `LIKES_PER_HOUR` still works); repeating what is already so does
not. No response, event or share carries how many stamps a note has: every note shows its `stamps`
(at most the 5 most recent active at that instant, oldest first) and `my_stamp` (the reader's own,
`null` in history, shares and events). Other sessions get the stamps through `note.stamps`. History
shows the stamps that were active at the selected instant. Migration `0010` turned every like of
`0006` into a `heart` stamp keeping the anonymous intervals, and the retention job clears the
stamper identity after `RETENTION_DAYS` from the last change.

The share window creates a fridge link to `/?at=<ISO>` or a note link to `/n/<id>`. Both link
types can be copied, and both offer PNGs in story (1080×1920), square (1080×1080) and wide
(1200×630) formats. The window prepares all three one at a time, prioritizing the selected format. Browsers with file sharing can open their native share sheet. The frontend server adds
Open Graph metadata to the local links using `PUBLIC_ORIGIN`. A social site needs to be able to
reach that origin to fetch the preview.

The renderer is only reachable by Docker services on the internal render network. It loads
a dedicated read-only route in Chromium, and requests to other origins are blocked. The API
caches cards with bounded memory and checks the currently visible set before returning a card
from the cache. When moderation hides a note, the API drops any cached card that included it.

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
| `{"type":"note.stamps","id","stamps":[{stamp,x,y}]}` | The stamps a note shows changed: its (at most 5) most recent ones, oldest first, the same for every socket, never `my_stamp` and never a count. |
| `{"type":"visitors","date","count"}` | Lifetime visits, right after the first `presence` and whenever the count rises. See Visitors. |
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
| `1009` | Frame over 1 KiB. Both entry points set uvicorn's WebSocket limit to 1024 bytes so oversize frames are rejected before buffering. |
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
can see a count that is a moment behind. The page shows it as "N people in the kitchen" on the taskbar at every
screen size; on narrow ones only the dot and the number are drawn and the sentence stays as the accessible name.
Click or tap the button to see the kitchen's anonymous names and cursor colors, including your own. The other visitors' cursors are always shown on the live door (never in a past view), whether or not the list is open.

The top plate shows one cell per place on the fridge, with occupied cells colored in and the room left
printed across the grid. The "About this fridge" footer link opens the project story and credits in a dialog.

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

### Search engines

The frontend server (`server.mjs` in production, a Vite middleware in development) writes the
page metadata into the HTML it serves, in Spanish by default and in English with `?lang=en`.
`/` and `/about` get a `<title>`, description, canonical link, Open Graph and `twitter:card`
tags, and a short heading and text inside `#root` that React replaces on mount. Their absolute
addresses come from `PUBLIC_ORIGIN`: the web server reads the same variable as the API (the
Dockerfile sets the production origin, and without it the dev server uses `http://localhost:5173`).
`/n/<id>`, any `?at=` view and `/_render/*` answer `X-Robots-Tag: noindex` (link previews still
read their Open Graph tags), and a path that is neither an app route nor a file is a real `404`
page. `public/robots.txt` and `public/sitemap.xml` carry the production origin as written. The
server passes the visitor's `Accept-Language` to the API when it asks for a card's text.

The titles and descriptions carry the phrases people search for (anonymous notes, shared fridge,
communal computing; «notas anónimas», «heladera compartida», «muro de notas»), and the About dialog is
a real page of text with a FAQ, in the rendered DOM and condensed in the `<noscript>`. `/` and `/about`
also get `hreflang` alternates (`es`, `en` with `?lang=en`, `x-default` the Spanish one) and `og:locale`
(`es_419` / `en_US`); a `WebApplication` JSON-LD node on `/` and a `FAQPage` on `/about` are written per
language by `shareMetadata.ts`, which repeats the FAQ of `src/i18n/locales` (the runtime image ships only that
file; a test keeps both equal). Noindex pages get none of this. `public/sitemap.xml` lists the four URLs
(`/`, `/about`, each with `?lang=en`) with alternates and `lastmod`: update the date when a page's text changes.

The site name Google shows comes from a `WebSite` JSON-LD node in `index.html` (name `fridge-notes`).
The icons are in `public/`: `favicon.svg` for browsers, and `favicon-48/96/192.png`, `favicon.ico`
(16/32/48) and `apple-touch-icon.png` for Google Search, which does not read SVG. They are
rasterised from `favicon.svg`; if the art changes, render them again.

### Browser tests

With the normal local stack stopped and from the repository root, use a separate project for
the disposable test database. This override simulates two network identities for concurrent
posting. Use it only with the Playwright stack, which remains on loopback.

```bash
docker compose -p fridge-notes-e2e -f docker-compose.yml -f compose.e2e.yml up --build -d --wait
cd frontend
npx playwright install chromium
npm run test:e2e
cd ..
docker compose -p fridge-notes-e2e -f docker-compose.yml -f compose.e2e.yml down -v
```

## Configuration

Copy `env.example` to `.env`. It only contains placeholders; never commit real secrets.
`IP_HASH_SECRET` is the key used to HMAC-hash client IPs, so no raw IP is ever stored. It must be at least 16 characters; generate a real value with
`python -c "import secrets; print(secrets.token_urlsafe(32))"`. Changing it makes every visitor look
new, which resets the rate limits and lets earlier reporters report again.

| Variable | Default | Meaning |
|----------|---------|---------|
| `TRUSTED_PROXY_HOPS` | `0` | Trusted reverse proxies in front of the api; above 0, `X-Forwarded-For` is read (see Moderation). `docker-compose.yml` sets `"1"` for the `api` service behind the Vite dev proxy. |
| `NOTE_INTERVAL_SECONDS` | `30` | Minimum seconds between two notes of one visitor. |
| `NOTES_PER_HOUR` | `10` | Notes per visitor per hour. |
| `REPORTS_PER_HOUR` | `20` | Reports per visitor per hour. |
| `RETENTION_DAYS` | `30` | Age after which `notes.author_hash` is nulled and `note_reports` rows are deleted (see Retention). |
| `RETENTION_SCRUB_INTERVAL_SECONDS` | `3600` | How often each worker tries the retention scrub (it also runs once at startup). |
