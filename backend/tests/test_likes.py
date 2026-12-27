import asyncio

from tests.conftest import BuildClient, MakeFridge, NewFridge, Workers
from tests.test_notes_api import note_in
from tests.ws_support import connect

VISITOR = {"x-forwarded-for": "198.51.100.21"}
OTHER = {"x-forwarded-for": "198.51.100.22"}


async def test_like_is_personal_idempotent_and_historical(
    build_client: BuildClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    client = await build_client(trusted_proxy_hops=1)
    base = f"/api/fridges/{fridge.slug}/notes"
    note = (await client.post(base, json=note_in(), headers=OTHER)).json()
    del note["withdraw_key"]
    endpoint = f"{base}/{note['id']}/like"

    results = await asyncio.gather(*(client.put(endpoint, headers=VISITOR) for _ in range(8)))
    assert all(result.json() == {"like_count": 1, "liked": True} for result in results)
    view = (await client.get(base, headers=VISITOR)).json()
    assert view["notes"][0] == {**note, "like_count": 1, "liked": True}
    assert (await client.get(base, headers=OTHER)).json()["notes"][0]["liked"] is False

    assert (await client.delete(endpoint, headers=VISITOR)).json() == {
        "like_count": 0,
        "liked": False,
    }
    assert (await client.delete(endpoint, headers=VISITOR)).json()["like_count"] == 0
    history = (await client.get(base, params={"at": view["at"]}, headers=VISITOR)).json()
    assert history["notes"][0] == {**note, "like_count": 1}
    assert (
        await client.put(endpoint, params={"at": view["at"]}, headers=VISITOR)
    ).status_code == 409


async def test_limiter_counts_add_and_remove_but_allows_retries(
    build_client: BuildClient, make_fridge: MakeFridge
) -> None:
    fridge = await make_fridge()
    client = await build_client(trusted_proxy_hops=1, likes_per_hour=2)
    base = f"/api/fridges/{fridge.slug}/notes"
    note = (await client.post(base, json=note_in(), headers=OTHER)).json()
    endpoint = f"{base}/{note['id']}/like"
    assert (await client.put(endpoint, headers=VISITOR)).status_code == 200
    assert (await client.delete(endpoint, headers=VISITOR)).status_code == 200
    assert (await client.delete(endpoint, headers=VISITOR)).status_code == 200
    limited = await client.put(endpoint, headers=VISITOR)
    assert limited.status_code == 429 and int(limited.headers["Retry-After"]) > 0
    assert (await client.put(endpoint, headers=OTHER)).status_code == 200


def test_like_count_fans_out_across_workers(workers: Workers, new_fridge: NewFridge) -> None:
    fridge = new_fridge()
    a, b = workers(), workers()
    base = f"/api/fridges/{fridge.slug}/notes"
    note = a.post(base, json=note_in(), headers=OTHER).json()
    with connect(b, fridge.slug) as socket:
        socket.joined()
        assert a.put(f"{base}/{note['id']}/like", headers=VISITOR).status_code == 200
        assert socket.recv_type("note.likes") == {
            "type": "note.likes",
            "id": note["id"],
            "like_count": 1,
        }
