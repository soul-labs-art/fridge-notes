import threading
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any
from urllib.parse import parse_qs, urlparse

from app.domain.catalog import STAMPS
from app.infrastructure.share_images import JPEG, PNG
from tests.conftest import BuildClient, MakeFridge
from tests.test_moderation_memories import FakeRenderer, renderer  # noqa: F401
from tests.test_notes_api import note_in


async def test_share_targets_keep_an_exact_snapshot_and_respect_moderation(
    build_client: BuildClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    client = await build_client(trusted_proxy_hops=1)
    root = f"/api/fridges/{fridge.slug}"
    first = (
        await client.post(f"{root}/notes", json=note_in(), headers={"x-forwarded-for": "192.0.2.1"})
    ).json()
    at = datetime.now(UTC).isoformat()
    second = (
        await client.post(f"{root}/notes", json=note_in(), headers={"x-forwarded-for": "192.0.2.2"})
    ).json()

    share = await client.get(f"{root}/share/view", params={"at": at})
    assert share.status_code == 200
    assert [note["id"] for note in share.json()["notes"]] == [first["id"]]
    assert share.json()["notes"][0]["stamps"] == []
    stamp = {"stamp": STAMPS[0], "x": 0.25, "y": 0.5}
    stamped = await client.put(
        f"{root}/notes/{first['id']}/stamp", json=stamp, headers={"x-forwarded-for": "192.0.2.7"}
    )
    assert stamped.status_code == 200
    current_card = await client.get(f"{root}/share/view", params={"note": first["id"]})
    assert current_card.json()["notes"][0]["stamps"] == [stamp]
    old_card = await client.get(f"{root}/share/view", params={"at": at})
    assert old_card.json()["notes"][0]["stamps"] == []
    meta = await client.get(f"{root}/share/metadata", params={"note": second["id"]})
    assert meta.status_code == 200
    assert meta.json()["url"].endswith(f"/n/{second['id']}")
    assert (meta.json()["width"], meta.json()["height"]) == (1200, 630)

    for i in range(3, 6):
        report = await client.post(
            f"{root}/notes/{first['id']}/reports", headers={"x-forwarded-for": f"192.0.2.{i}"}
        )
        assert report.status_code == 202
    assert (await client.get(f"{root}/share/view", params={"at": at})).json()["notes"] == []
    for endpoint in ("view", "metadata", "image"):
        response = await client.get(f"{root}/share/{endpoint}", params={"note": first["id"]})
        assert response.status_code == 404


async def test_live_instants_within_a_minute_share_one_image_but_new_content_redraws(
    build_client: BuildClient,
    make_fridge: MakeFridge,
    renderer: FakeRenderer,  # noqa: F811
) -> None:
    fridge = await make_fridge()
    client = await build_client(trusted_proxy_hops=1, share_renderer_url=renderer.url)
    root = f"/api/fridges/{fridge.slug}"
    post = await client.post(
        f"{root}/notes", json=note_in(), headers={"x-forwarded-for": "192.0.2.1"}
    )
    assert post.status_code == 201
    minute = datetime.now(UTC).replace(second=0, microsecond=0)

    def image(at: datetime):  # type: ignore[no-untyped-def]
        return client.get(f"{root}/share/image", params={"at": at.isoformat(), "format": "wide"})

    first = await image(minute)
    again = await image(minute.replace(microsecond=1))
    assert (first.status_code, again.status_code) == (200, 200)
    assert again.content == first.content
    assert renderer.renders == 1

    await client.post(f"{root}/notes", json=note_in(), headers={"x-forwarded-for": "192.0.2.2"})
    redrawn = await image(datetime.now(UTC))
    assert redrawn.content != first.content
    assert renderer.renders == 2


async def test_past_instants_keep_their_exact_image(
    build_client: BuildClient,
    make_fridge: MakeFridge,
    renderer: FakeRenderer,  # noqa: F811
) -> None:
    fridge = await make_fridge()
    client = await build_client(trusted_proxy_hops=1, share_renderer_url=renderer.url)
    root = f"/api/fridges/{fridge.slug}"
    await client.post(f"{root}/notes", json=note_in(), headers={"x-forwarded-for": "192.0.2.1"})
    past = (datetime.now(UTC) - timedelta(hours=1)).replace(second=0, microsecond=0)

    for at in (past, past.replace(microsecond=1)):
        response = await client.get(
            f"{root}/share/image", params={"at": at.isoformat(), "format": "wide"}
        )
        assert response.status_code == 200
    assert renderer.renders == 2


class TypedRenderer:
    """Stands in for the renderer: the type asked for decides the bytes; requests are recorded."""

    def __init__(self, answer: dict[str, bytes] | None = None) -> None:
        self.requests: list[dict[str, list[str]]] = []
        self.answer = answer or {"png": PNG, "jpeg": JPEG}
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                query = parse_qs(urlparse(self.path).query)
                owner.requests.append(query)
                kind = query.get("type", ["png"])[0]
                body = owner.answer[kind] + f"render {len(owner.requests)}".encode()
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args: Any) -> None:
                pass

        self._server = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self._server.server_port}"
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)

    def __enter__(self) -> "TypedRenderer":
        self._thread.start()
        return self

    def __exit__(self, *args: object) -> None:
        self._server.shutdown()
        self._server.server_close()
        self._thread.join()


async def test_a_link_preview_is_a_jpeg_cached_apart_from_the_png(
    build_client: BuildClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    with TypedRenderer() as typed:
        client = await build_client(trusted_proxy_hops=1, share_renderer_url=typed.url)
        root = f"/api/fridges/{fridge.slug}"
        await client.post(f"{root}/notes", json=note_in(), headers={"x-forwarded-for": "192.0.2.1"})
        minute = datetime.now(UTC).replace(second=0, microsecond=0).isoformat()

        def image(kind: str | None):  # type: ignore[no-untyped-def]
            params = {"at": minute, "format": "wide", **({"type": kind} if kind else {})}
            return client.get(f"{root}/share/image", params=params)

        jpeg = await image("jpeg")
        assert jpeg.status_code == 200
        assert jpeg.headers["content-type"] == "image/jpeg"
        assert jpeg.headers["cache-control"] == "no-store"
        assert jpeg.content.startswith(JPEG)
        assert len(jpeg.content) < 300_000
        assert typed.requests[-1]["type"] == ["jpeg"]

        png = await image(None)
        assert png.headers["content-type"] == "image/png"
        assert png.content.startswith(PNG)
        assert len(typed.requests) == 2

        assert (await image("jpeg")).content == jpeg.content
        assert (await image("png")).content == png.content
        assert len(typed.requests) == 2


async def test_a_jpeg_preview_of_a_hidden_note_is_never_served(
    build_client: BuildClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    with TypedRenderer() as typed:
        client = await build_client(trusted_proxy_hops=1, share_renderer_url=typed.url)
        root = f"/api/fridges/{fridge.slug}"
        note = (
            await client.post(
                f"{root}/notes", json=note_in(), headers={"x-forwarded-for": "192.0.2.1"}
            )
        ).json()
        params = {"note": note["id"], "type": "jpeg"}
        assert (await client.get(f"{root}/share/image", params=params)).status_code == 200
        for i in range(3, 6):
            await client.post(
                f"{root}/notes/{note['id']}/reports", headers={"x-forwarded-for": f"192.0.2.{i}"}
            )
        hidden = await client.get(f"{root}/share/image", params=params)
        assert hidden.status_code == 404
        assert len(typed.requests) == 1


async def test_a_renderer_answer_of_the_wrong_type_is_not_served_as_a_jpeg(
    build_client: BuildClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    with TypedRenderer({"png": PNG, "jpeg": PNG}) as typed:
        client = await build_client(trusted_proxy_hops=1, share_renderer_url=typed.url)
        root = f"/api/fridges/{fridge.slug}"
        note = (
            await client.post(
                f"{root}/notes", json=note_in(), headers={"x-forwarded-for": "192.0.2.1"}
            )
        ).json()
        response = await client.get(
            f"{root}/share/image", params={"note": note["id"], "type": "jpeg"}
        )
        assert response.status_code == 503


async def test_an_unknown_image_type_is_refused(
    build_client: BuildClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    with TypedRenderer() as typed:
        client = await build_client(share_renderer_url=typed.url)
        response = await client.get(
            f"/api/fridges/{fridge.slug}/share/image",
            params={"note": "00000000-0000-4000-8000-000000000000", "type": "gif"},
        )
        assert response.status_code == 422
        assert typed.requests == []
