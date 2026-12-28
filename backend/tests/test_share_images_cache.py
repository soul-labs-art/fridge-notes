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


async def test_an_image_over_the_byte_cap_is_served_but_not_cached() -> None:
    images = CountingImages()
    path = f"{24 * MEGABYTE + 1}-huge"
    assert len(await fetch(images, path)) == 24 * MEGABYTE + 1

    await fetch(images, path, visitor=1)
    assert images.renders == [path, path]
    assert len(images._cache) == 0


async def test_an_image_exactly_at_the_byte_cap_is_kept() -> None:
    images = CountingImages()
    path = f"{24 * MEGABYTE}-exact"
    await fetch(images, path)

    await fetch(images, path, visitor=1)
    assert images.renders == [path]


async def test_a_big_image_evicts_older_ones_until_the_total_fits() -> None:
    images = CountingImages()
    small = [f"{5 * MEGABYTE}-{n}" for n in range(4)]
    for visitor, path in enumerate(small):
        await fetch(images, path, visitor)
    big = f"{20 * MEGABYTE}-big"  # 20 + 4 x 5 = 40 MB: all four older ones must go
    await fetch(images, big, visitor=10)

    assert list(images._cache) == [big]
    await fetch(images, big, visitor=11)
    assert images.renders == [*small, big]
    await fetch(images, small[3], visitor=12)  # even the newest small one was dropped
    assert images.renders[-1] == small[3]


async def test_a_cache_hit_refreshes_recency_before_the_cap_evicts() -> None:
    images = CountingImages()
    first, second, third = (f"{10 * MEGABYTE}-{n}" for n in range(3))
    await fetch(images, first, visitor=0)
    await fetch(images, second, visitor=1)
    await fetch(images, first, visitor=2)  # a hit: `second` is now the oldest
    await fetch(images, third, visitor=3)  # 30 MB: the oldest goes

    assert list(images._cache) == [first, third]
    assert images.renders == [first, second, third]


async def test_invalidating_unknown_or_evicted_notes_is_safe() -> None:
    images = CountingImages()
    images.invalidate(uuid4())  # nothing cached yet

    other: CardContents = ((UUID(int=2), ()),)
    await images.image(f"{20 * MEGABYTE}-old", b"a", constant(other))
    await fetch(images, f"{20 * MEGABYTE}-new", visitor=1)  # evicts the first
    assert list(images._cache) == [f"{20 * MEGABYTE}-new"]

    images.invalidate(UUID(int=2))  # the evicted note's id
    images.invalidate(uuid4())
    assert list(images._cache) == [f"{20 * MEGABYTE}-new"]
    images.invalidate(NOTE)
    assert len(images._cache) == 0


async def test_changed_contents_render_again_and_replace_the_cached_image() -> None:
    images = CountingImages()
    before: CardContents = ((NOTE, ()),)
    after: CardContents = ((NOTE, ()), (UUID(int=3), ()))
    await images.image("1000-card", b"a", constant(before))
    await images.image("1000-card", b"b", constant(before))
    assert images.renders == ["1000-card"]

    await images.image("1000-card", b"c", constant(after))
    assert images.renders == ["1000-card", "1000-card"]
    await images.image("1000-card", b"d", constant(after))
    assert images.renders == ["1000-card", "1000-card"]
    assert len(images._cache) == 1


async def test_requests_that_share_a_key_share_the_image_while_the_content_is_the_same() -> None:
    images = CountingImages()
    visitor = b"v"

    first = await images.image("1000-a", visitor, constant(), key="minute")
    again = await images.image("1000-b", visitor, constant(), key="minute")
    assert again == first
    assert images.renders == ["1000-a"]

    changed: CardContents = ((NOTE, ()), (uuid4(), ()))
    await images.image("1000-c", visitor, constant(changed), key="minute")
    assert images.renders == ["1000-a", "1000-c"]


async def test_hiding_a_note_drops_the_image_cached_under_a_shared_key() -> None:
    images = CountingImages()
    await images.image("1000-a", b"v", constant(), key="minute")
    images.invalidate(NOTE)
    await images.image("1000-b", b"v", constant(), key="minute")
    assert images.renders == ["1000-a", "1000-b"]


async def test_the_same_card_as_png_and_jpeg_is_cached_under_two_keys() -> None:
    images = CountingImages()
    visitor = b"v"
    png = await images.image("1000-type=png", visitor, constant(), key="png")
    jpeg = await images.image("900-type=jpeg", visitor, constant(), key="jpeg")
    assert (len(png), len(jpeg)) == (1000, 900)
    assert await images.image("1000-type=png", visitor, constant(), key="png") == png
    assert await images.image("900-type=jpeg", visitor, constant(), key="jpeg") == jpeg
    assert images.renders == ["1000-type=png", "900-type=jpeg"]
