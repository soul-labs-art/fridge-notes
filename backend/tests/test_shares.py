from datetime import UTC, datetime, timedelta

from app.domain.catalog import STAMPS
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
