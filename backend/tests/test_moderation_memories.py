"""T1 (S8): a note removed by moderation never appears in the memories.

Memories are the past views (`?at=`), the calendar, the share data and the cached share images.
Every test hides the note the way the app does, with enough reports, and reads through HTTP.
"""

import threading
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncEngine

from app.domain.entities import PUBLIC_STATUSES, NoteStatus
from tests.conftest import BuildClient, FridgeFixture, MakeFridge
from tests.test_history_api import as_of, calendar_of, ids, pin
from tests.test_notes_api import insert_note, note_in
from tests.test_reports_api import ip, report

PNG = b"\x89PNG\r\n\x1a\n"


async def hide(client: AsyncClient, fridge: FridgeFixture, note_id: str) -> None:
    """Report the note from as many distinct visitors as the fridge needs to hide it."""
    for n in range(1, 4):
        response = await report(client, fridge, note_id, ip(n))
        assert response.status_code == 202, response.text
    assert response.json() == {"hidden": True}


def today_count(month_response: Any) -> int:
    today = datetime.now(UTC).date().isoformat()
    days = {day["date"]: day["note_count"] for day in month_response.json()["days"]}
    return int(days[today])


async def test_a_pinned_note_hidden_by_reports_is_in_no_memory(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    root = f"/api/fridges/{fridge.slug}"
    kept, flagged = await pin(client, fridge), await pin(client, fridge)
    before = datetime.now(UTC)
    month = f"{before:%Y-%m}"
    assert ids(await as_of(client, fridge, before)) == [kept["id"], flagged["id"]]
    assert today_count(await calendar_of(client, fridge, month)) == 2
    share_before = await client.get(f"{root}/share/view", params={"at": before.isoformat()})
    assert [n["id"] for n in share_before.json()["notes"]] == [kept["id"], flagged["id"]]
    assert (
        await client.get(f"{root}/share/view", params={"note": flagged["id"]})
    ).status_code == 200

    await hide(client, fridge, flagged["id"])

    # An instant before it was hidden, and now.
    assert ids(await as_of(client, fridge, before)) == [kept["id"]]
    assert ids(await as_of(client, fridge, datetime.now(UTC))) == [kept["id"]]
    # Its day in the calendar no longer counts it.
    assert today_count(await calendar_of(client, fridge, month)) == 1
    # The share of a fridge instant, before it was hidden and now.
    for at in (before, datetime.now(UTC)):
        view = await client.get(f"{root}/share/view", params={"at": at.isoformat()})
        assert view.status_code == 200
        assert [n["id"] for n in view.json()["notes"]] == [kept["id"]]
    # The share of the note itself.
    for endpoint in ("view", "metadata", "image"):
        response = await client.get(f"{root}/share/{endpoint}", params={"note": flagged["id"]})
        assert response.status_code == 404, endpoint
        assert response.json() == {"error": {"code": "note_not_found"}}
    # The note that was not moderated is still there.
    assert (await client.get(f"{root}/share/view", params={"note": kept["id"]})).status_code == 200


@pytest.mark.parametrize("status", list(NoteStatus))
async def test_every_status_is_shown_in_the_memories_only_if_it_is_public(
    client: AsyncClient, make_fridge: MakeFridge, engine: AsyncEngine, status: NoteStatus
) -> None:
    fridge = await make_fridge()
    root = f"/api/fridges/{fridge.slug}"
    start = datetime.now(UTC) - timedelta(minutes=10)
    fell_at = start + timedelta(minutes=8) if status is NoteStatus.FALLEN else None
    note = await insert_note(
        engine,
        fridge,
        status=status.value,
        created_at=start,
        expires_at=start + timedelta(days=1),
        fell_at=fell_at,
    )
    shown = status in PUBLIC_STATUSES
    during = start + timedelta(minutes=5)

    assert (note in ids(await as_of(client, fridge, during))) is shown
    month = await calendar_of(client, fridge, f"{start:%Y-%m}")
    counted = {d["date"]: d["note_count"] for d in month.json()["days"]}.get(f"{start:%Y-%m-%d}")
    assert counted == (1 if shown else 0)
    view = await client.get(f"{root}/share/view", params={"at": during.isoformat()})
    assert (note in [n["id"] for n in view.json()["notes"]]) is shown
    single = await client.get(f"{root}/share/view", params={"note": note})
    assert single.status_code == (200 if shown else 404)


def test_a_note_removed_by_moderation_is_not_public() -> None:
    assert NoteStatus.HIDDEN not in PUBLIC_STATUSES


class FakeRenderer:
    """Stands in for the renderer: every render is a different PNG, and they are counted."""

    def __init__(self) -> None:
        self.renders = 0
        renderer = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                renderer.renders += 1
                body = PNG + f"render {renderer.renders}".encode()
                self.send_response(200)
                self.send_header("Content-Type", "image/png")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args: Any) -> None:
                pass

        self._server = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self._server.server_port}"
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._server.shutdown()
        self._server.server_close()
        self._thread.join()


@pytest.fixture
def renderer() -> Iterator[FakeRenderer]:
    fake = FakeRenderer()
    fake.start()
    try:
        yield fake
    finally:
        fake.stop()


async def test_a_cached_share_image_is_never_served_after_its_note_is_hidden(
    build_client: BuildClient, make_fridge: MakeFridge, renderer: FakeRenderer
) -> None:
    fridge = await make_fridge()
    client = await build_client(trusted_proxy_hops=1, share_renderer_url=renderer.url)
    root = f"/api/fridges/{fridge.slug}"
    pinned = [
        (
            await client.post(
                f"{root}/notes", json=note_in(), headers={"x-forwarded-for": f"192.0.2.{n}"}
            )
        ).json()["id"]
        for n in (1, 2)
    ]
    at = {"at": datetime.now(UTC).isoformat(), "format": "wide"}
    instant = await client.get(f"{root}/share/image", params=at)
    again = await client.get(f"{root}/share/image", params=at)
    card = await client.get(f"{root}/share/image", params={"note": pinned[1], "format": "wide"})
    assert (instant.status_code, again.status_code, card.status_code) == (200, 200, 200)
    assert again.content == instant.content  # served from the cache
    assert renderer.renders == 2  # one for the instant, one for the note

    for n in range(3, 6):
        response = await client.post(
            f"{root}/notes/{pinned[1]}/reports", headers={"x-forwarded-for": f"192.0.2.{n}"}
        )
        assert response.status_code == 202

    renders = renderer.renders
    after = await client.get(f"{root}/share/image", params=at)
    assert after.status_code == 200
    assert after.content != instant.content  # drawn again, without the hidden note
    assert renderer.renders == renders + 1
    gone = await client.get(f"{root}/share/image", params={"note": pinned[1], "format": "wide"})
    assert gone.status_code == 404
    assert renderer.renders == renders + 1  # nothing was drawn for it


async def test_the_share_metadata_of_a_fridge_instant_carries_no_hidden_note(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    # The metadata names an instant, never a note: it is the link the card is drawn from, so what
    # can leak is the hidden note's id (here) or its picture (the view and image tests above).
    fridge = await make_fridge()
    root = f"/api/fridges/{fridge.slug}"
    kept, flagged = await pin(client, fridge), await pin(client, fridge)
    before = datetime.now(UTC)
    await hide(client, fridge, flagged["id"])

    for at in (before, datetime.now(UTC)):
        metadata = await client.get(f"{root}/share/metadata", params={"at": at.isoformat()})
        assert metadata.status_code == 200
        assert flagged["id"] not in metadata.text
        view = await client.get(f"{root}/share/view", params={"at": at.isoformat()})
        assert [n["id"] for n in view.json()["notes"]] == [kept["id"]]


async def test_the_current_view_keeps_a_note_when_an_unrelated_note_is_hidden(
    client: AsyncClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    kept, flagged = await pin(client, fridge), await pin(client, fridge)
    seen = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]
    assert [n["id"] for n in seen] == [kept["id"], flagged["id"]]

    await hide(client, fridge, flagged["id"])

    current = (await client.get(f"/api/fridges/{fridge.slug}/notes")).json()["notes"]
    assert [n["id"] for n in current] == [kept["id"]]
    assert current == [seen[0]]
