from collections.abc import Awaitable, Callable
from uuid import UUID, uuid4

import pytest

from app.domain.errors import RateLimitedError
from app.infrastructure.share_images import (
    PNG,
    CardContents,
    RendererUnavailable,
    ShareImages,
)

NOTE = uuid4()
CONTENTS: CardContents = ((NOTE, ()),)
MEGABYTE = 1_000_000


class CountingImages(ShareImages):
    """Stands in for the renderer: each render is a PNG of the size the path names, and counted."""

    def __init__(self) -> None:
        super().__init__("http://renderer.invalid")
        self.renders: list[str] = []

    def _render(self, path: str) -> bytes:
        self.renders.append(path)
        # The path says how big the PNG is, in bytes: "<n>-<name>".
        size = int(path.split("-", 1)[0])
        return PNG + b"x" * (size - len(PNG))


def constant(contents: CardContents = CONTENTS) -> Callable[[], Awaitable[CardContents]]:
    async def read() -> CardContents:
        return contents

    return read


async def fetch(images: ShareImages, path: str, visitor: int = 0) -> bytes:
    return await images.image(path, visitor.to_bytes(4, "big"), constant())


async def test_total_cached_bytes_are_capped_and_the_oldest_images_go_first() -> None:
    images = CountingImages()
    paths = [f"{6 * MEGABYTE}-{n}" for n in range(5)]  # 30 MB in five entries, well under 16
    for visitor, path in enumerate(paths):
        assert len(await fetch(images, path, visitor)) == 6 * MEGABYTE

    for visitor, path in enumerate(paths[1:], start=10):  # the newest four (24 MB) are cached
        await fetch(images, path, visitor)
    assert images.renders == paths

    await fetch(images, paths[0], visitor=20)  # the oldest was dropped to stay under the cap
    assert images.renders == [*paths, paths[0]]


async def test_a_cache_hit_keeps_the_image_among_the_newest() -> None:
    images = CountingImages()
    paths = [f"{6 * MEGABYTE}-{n}" for n in range(4)]
    for visitor, path in enumerate(paths):
        await fetch(images, path, visitor)
    await fetch(images, paths[0], visitor=10)  # touching the oldest makes paths[1] the oldest
    await fetch(images, f"{6 * MEGABYTE}-extra", visitor=11)

    await fetch(images, paths[0], visitor=12)
    assert images.renders == [*paths, f"{6 * MEGABYTE}-extra"]
    await fetch(images, paths[1], visitor=13)
    assert images.renders[-1] == paths[1]


async def test_at_most_sixteen_images_are_cached_whatever_their_size() -> None:
    images = CountingImages()
    paths = [f"1000-{n}" for n in range(17)]
    for visitor, path in enumerate(paths):
        await fetch(images, path, visitor)

    await fetch(images, paths[1], visitor=40)  # still cached
    assert images.renders == paths
    await fetch(images, paths[0], visitor=41)  # the oldest of 17 was dropped
    assert images.renders == [*paths, paths[0]]


async def test_invalidating_a_note_drops_only_the_images_that_show_it() -> None:
    images = CountingImages()
    other: CardContents = ((UUID(int=1), ()),)
    await fetch(images, "1000-mine")
    await images.image("1000-other", b"v", constant(other))

    images.invalidate(NOTE)

    await fetch(images, "1000-mine", visitor=1)
    await images.image("1000-other", b"v2", constant(other))
    assert images.renders == ["1000-mine", "1000-other", "1000-mine"]


async def test_an_image_whose_note_changed_while_rendering_is_not_cached_or_served() -> None:
    images = CountingImages()
    reads: list[CardContents] = [CONTENTS, ((NOTE, ()), (uuid4(), ()))]

    async def read() -> CardContents:
        return reads.pop(0)

    with pytest.raises(RendererUnavailable):
        await images.image("1000-changed", b"visitor", read)

    await fetch(images, "1000-changed")
    assert images.renders == ["1000-changed", "1000-changed"]


async def test_the_visitor_limit_still_applies() -> None:
    images = CountingImages()
    for _ in range(20):
        await fetch(images, "1000-one")
    with pytest.raises(RateLimitedError):
        await fetch(images, "1000-one")
