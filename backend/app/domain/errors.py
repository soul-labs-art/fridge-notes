class FridgeNotFoundError(Exception):
    def __init__(self, slug: str) -> None:
        super().__init__(f"fridge not found: {slug}")
        self.slug = slug


class NoteNotFoundError(Exception):
    """The note does not exist on this fridge, or is no longer on it (hidden, fallen, expired)."""

    def __init__(self, note_id: str) -> None:
        super().__init__(f"note not found: {note_id}")
        self.note_id = note_id


class NotYourNoteError(Exception):
    """The withdrawal key is missing or wrong, or the note was pinned before keys existed."""

    def __init__(self, note_id: str) -> None:
        super().__init__(f"not the author of note {note_id}")
        self.note_id = note_id


class FutureInstantError(Exception):
    """The fridge has no memory of what has not happened yet."""

    def __init__(self) -> None:
        super().__init__("that instant is in the future")


class RateLimitedError(Exception):
    def __init__(self, retry_after: int) -> None:
        super().__init__(f"rate limited, retry in {retry_after}s")
        self.retry_after = retry_after


class TextRejectedError(Exception):
    def __init__(self) -> None:
        super().__init__("text rejected by the filter")
