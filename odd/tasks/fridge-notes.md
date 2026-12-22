# fridge-notes — communal fridge of anonymous notes

A shared, anonymous fridge where anyone pins notes (text, drawing, stickers) in real time.
Status: plan approved (L12); implementation in progress — visual directions on the design canvas run in parallel with backend T1–T5.

## Specs

- **S1 Stack.** "hagamos una pagina web con un backend en python con fastapi, orm sqlAlchemy y base de datos en postgress, front en react, usando buenas practicas, solid."
- **S2 Philosophy and aesthetic.** "Filosofía: Communal Computing, poetic internet" / "Estética: Net Art, Indie Web, Digital Nostalgia"
- **S3 Anonymous notes.** "Poner notitas en un refrigerador, cualquiera puede entrar y dejar una notita de forma anonima, no necesita registro ni nada"
- **S4 Concurrency.** "debe soportar personas en simultaneo dejando notas"
- **S5 Visuals, drawing, stickers.** "hacer diseños bonitos, poder dibujar en las notas también, poner stickers, busca una librearía de iconos y todos los aspectos visuales, para los stickers etc..."
- **S6 Note lifespan.** "Ambas: se desvanece y además hay tope de lugar"
- **S7 Others' notes.** "Solo mirarlas"
- **S8 Own notes.** "No: una vez pegada, es del refri"
- **S9 Moderation.** "Rate limit + filtro de texto + botón reportar (se oculta con N reportes)"
- **S10 Fridges.** "Una sola heladera global (rec. para el MVP, el modelo ya queda listo para varias)"
- **S11 Presence.** "Lo anterior + cursores fantasma de los demás" — where "lo anterior" is: "Contador \"3 personas en la cocina\" + notas que aparecen en vivo"
- **S12 Deployment.** "Por ahora solo local con Docker Compose"
- **S13 UI language.** "Ambos (i18n)"
- **S14 Name.** "fridge-notes"

## Tasks

| ID | Specs | Route | Risk | Commit |
|----|-------|-------|------|--------|
| T1 | S1, S12 | writer: monorepo scaffold (`backend/` uv + FastAPI + ruff + mypy + pytest, `frontend/` Vite + React + TS + ESLint + Vitest, `docker-compose.yml` postgres/api/web, `/health`, README) | item 5 (dependencies, environment) | — |
| T2 | S1, S3, S10 | writer: domain entities and ports, SQLAlchemy 2.0 async models, Alembic initial migration, repositories, seed of the global fridge | none (new schema, rebuildable) | — |
| T3 | S3, S4, S5, S6, S7, S8 | writer: `PinNote` use case + `POST/GET /api/fridges/{slug}/notes`, payload validation (text, strokes, sticker catalog ids), atomic capacity eviction, expiry filter + purge job | item 4 (concurrent eviction) | — |
| T4 | S9 | writer: HMAC IP hashing, rate limiting, es/en text filter, `POST .../notes/{id}/reports` with auto-hide at N | item 2 (abuse guards) | — |
| T5 | S4, S11 | writer: WebSocket gateway, `PgEventBus` (LISTEN/NOTIFY), note events, presence count, throttled ghost cursors | item 4 (fan-out across workers) | — |
| T6 | S2, S5, S7, S13 | writer: visual foundation (tokens, 98.css, fonts, pixelarticons), i18n es/en, API client, store, read-only fridge view with ageing/fade | none | — |
| T7 | S3, S5, S8 | writer: note composer (text, paper, font, perfect-freehand drawing, OpenMoji sticker picker), placement, submit, i18n error codes | none | — |
| T8 | S4, S9, S11 | writer: WS client with reconnect, live notes, presence counter, ghost cursors, fall/hide animations, report button | item 4 | — |
| T9 | S2, S4, S5 | writer: about/credits page (OpenMoji attribution, 88×31), accessibility pass, Playwright e2e with two browsers pinning at once | none | — |

## Log

- **L1 (user, original request, verbatim):** "Crea una carpeta para el siguiente proyecto. Vamos a planear y me dices lo que no entiendas, tambien haces propuestas, si ves huecos en arquitectura o cosas me dices y lo hacemos bien.

  hagamos una pagina web con un backend en python con fastapi, orm sqlAlchemy y base de datos en postgress, front en react, usando buenas practicas, solid.
  Filosofía: Communal Computing, poetic internet
  Estética: Net Art, Indie Web, Digital Nostalgia
  Idea: Poner notitas en un refrigerador, cualquiera puede entrar y dejar una notita de forma anonima, no necesita registro ni nada, debe soportar personas en simultaneo dejando notas, hacer diseños bonitos, poder dibujar en las notas  también, poner stickers, busca una librearía de iconos y todos los aspectos visuales, para los stickers etc..."
- **L2 (user, decisions form, 2026-12-22):** lifespan = "Ambas: se desvanece y además hay tope de lugar"; others = "Solo mirarlas"; edit_own = "No: una vez pegada, es del refri"; moderation = "Rate limit + filtro de texto + botón reportar (se oculta con N reportes) (rec.)"; fridges = "Una sola heladera global (rec. para el MVP, el modelo ya queda listo para varias)"; presence = "Lo anterior + cursores fantasma de los demás"; deploy = "Por ahora solo local con Docker Compose (rec.)"; ui_lang = "Ambos (i18n)"; name = "fridge-notes".
- **L3 (evidence, environment):** Node v24.20.0 and Docker 29.9.2 available; Python not installed (only the Microsoft Store alias). Dev runs through Docker Compose; local `uv` is optional for the IDE.
- **L4 (evidence, licenses verified 2026-12-22):** pixelarticons 1036 free icons, MIT. OpenMoji CC BY-SA 4.0, attribution required. Fluent Emoji MIT (alternative). tldraw SDK v4+ needs a license key in production → rejected; drawing uses perfect-freehand (MIT) on SVG.
- **L5 (agent decision, follows from S7 + S8):** notes are immutable and append-only after pinning. No move/edit endpoints exist, so there is no write conflict between users; the only shared mutable state is fridge capacity (T3) and report counts (T4).
- **L6 (agent proposal, awaiting confirmation) — tunable defaults stored on the `fridges` row:** capacity 150 notes; TTL 7 days with visual ageing (paper yellows, ink fades, tape peels) computed client-side from `created_at`/`expires_at`; when full, the oldest visible note "falls" (status `fallen`); expired and fallen notes are hard-deleted by a purge job after 24 h (data minimisation); hide after 3 distinct reports; rate limit 1 note / 30 s and 10 / hour per IP hash; reports 20 / hour.
- **L7 (agent proposal) — note payload limits:** text ≤ 280 chars (plain text, never rendered as HTML); ≤ 64 strokes, ≤ 2 000 points total, 6 ink colours; ≤ 6 stickers from the server-side catalog by id; position x/y normalised 0–1, rotation −12°…12°, z ordered by insertion.
- **L8 (agent design) — data model:** `fridges(id uuid pk, slug unique, name, capacity int, note_ttl interval, created_at)`; `notes(id uuid pk, fridge_id fk, body text null, paper text, font text, x real, y real, rotation real, drawing jsonb, stickers jsonb, author_hash bytea, status enum(visible, hidden, fallen), report_count int, created_at, expires_at)` with index `(fridge_id, status, created_at)`; `note_reports(note_id fk, reporter_hash bytea, created_at, pk(note_id, reporter_hash))`. Drawing and stickers are jsonb because notes are immutable and always loaded whole.
- **L9 (agent design) — concurrency:** pinning runs in one transaction that locks the fridge row (`SELECT … FOR UPDATE`), inserts, then marks the overflow as `fallen`, so parallel pins never exceed capacity; tested with ≥ 100 concurrent POSTs. Realtime fan-out goes through an `EventBus` port; `PgEventBus` uses LISTEN/NOTIFY so it works with several uvicorn workers; ghost cursors are ephemeral, never persisted, client-throttled to ~15 Hz and batched server-side every 100 ms.
- **L10 (agent design) — privacy and security:** no accounts, no cookies required; IP is stored only as HMAC-SHA256 with a secret from env (`.env.example` holds a placeholder, never a real value); `X-Forwarded-For` trusted only when configured; users never upload images — stickers are catalog ids; strict CSP; API returns error codes and the frontend translates them (es/en).
- **L12 (user, 2026-12-22):** defaults — "Sí, así están bien" (L6 and L7 confirmed); next step — "Diseño visual + backend en paralelo".
- **L11 (agent design) — backend layering (SOLID):** `domain/` (entities, `NoteRepository`/`EventBus`/`RateLimiter`/`TextFilter` Protocols) ← `application/` (use cases) ← `infrastructure/` (SQLAlchemy repos, PgEventBus, filters) and `api/` (routers, WS, Pydantic schemas). Dependencies point inward; wiring through FastAPI `Depends`. Frontend: Vite + React + TS, Zustand (realtime state), TanStack Query (REST), react-i18next.
