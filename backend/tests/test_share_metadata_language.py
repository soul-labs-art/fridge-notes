"""T16 (S21, S22): the Open Graph title and description of a share, in es or en."""

import pytest
from httpx import AsyncClient

from tests.conftest import BuildClient, MakeFridge
from tests.test_notes_api import note_in

TEXTS = {
    "es": {
        "note": "Una nota en la heladera · fridge-notes",
        "moment": "Un momento en la heladera · fridge-notes",
        "description": "Hecho con amor desde un banco del internet",
    },
    "en": {
        "note": "A note on the fridge · fridge-notes",
        "moment": "A moment on the fridge · fridge-notes",
        "description": "Made with love from an internet bench",
    },
}


async def shared(client: AsyncClient, slug: str) -> tuple[str, str]:
    response = await client.post(
        f"/api/fridges/{slug}/notes", json=note_in(), headers={"x-forwarded-for": "192.0.2.77"}
    )
    assert response.status_code == 201
    return str(response.json()["id"]), str(response.json()["created_at"])


CASES = {
    "default is es": ({}, {}, "es"),
    "lang=en": ({"lang": "en"}, {}, "en"),
    "lang=es": ({"lang": "es"}, {}, "es"),
    "lang is case-insensitive": ({"lang": "EN"}, {}, "en"),
    "lang beats the header": ({"lang": "es"}, {"accept-language": "en-US,en;q=0.9"}, "es"),
    "header en-US": ({}, {"accept-language": "en-US,en;q=0.9"}, "en"),
    "header es-CO": ({}, {"accept-language": "es-CO,es;q=0.9,en;q=0.5"}, "es"),
    "header q order": ({}, {"accept-language": "es;q=0.3, en;q=0.9"}, "en"),
    "header skips unsupported": ({}, {"accept-language": "fr-FR, de;q=0.8, en;q=0.5"}, "en"),
    "header unsupported only": ({}, {"accept-language": "fr, de;q=0.8"}, "es"),
    "header wildcard": ({}, {"accept-language": "*"}, "es"),
    "unsupported lang falls back to the header": (
        {"lang": "fr"},
        {"accept-language": "en"},
        "en",
    ),
    "unsupported lang and no header": ({"lang": "fr"}, {}, "es"),
    "empty lang": ({"lang": ""}, {"accept-language": "en"}, "en"),
    "malformed header": ({}, {"accept-language": ";;q=,,en;q=zzz"}, "es"),
}


@pytest.mark.parametrize(
    ("query", "headers", "language"), list(CASES.values()), ids=list(CASES)
)
async def test_metadata_speaks_the_requested_language(
    build_client: BuildClient,
    make_fridge: MakeFridge,
    query: dict[str, str],
    headers: dict[str, str],
    language: str,
) -> None:
    fridge = await make_fridge()
    client = await build_client(trusted_proxy_hops=1)
    note_id, created_at = await shared(client, fridge.slug)
    root = f"/api/fridges/{fridge.slug}/share/metadata"
    expected = TEXTS[language]

    note = await client.get(root, params={"note": note_id, **query}, headers=headers)
    moment = await client.get(root, params={"at": created_at, **query}, headers=headers)

    for response, kind in ((note, "note"), (moment, "moment")):
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["title"] == expected[kind]
        assert body["description"] == expected["description"]
        assert response.headers["cache-control"] == "no-store"
        assert (body["width"], body["height"]) == (1200, 630)
    assert note.json()["url"].endswith(f"/n/{note_id}")
    assert "lang" not in note.json()["image"]
