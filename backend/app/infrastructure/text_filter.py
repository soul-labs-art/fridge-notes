"""Word-list text filter for slurs and obvious abuse, Spanish and English.

It is deliberately small and runs locally (no network, no model): a best-effort first line of
defence next to the reports. Text is normalised before matching so trivial disguises do not work:

- case and accents are dropped ("PÚTA" -> "puta", "maricón" -> "maricon");
- common leetspeak is undone: 0->o 1->i 3->e 4->a 5->s @->a ("n1gg3r" -> "nigger");
- every other character (spaces, punctuation, other digits, emoji) separates words;
- a letter may be stretched: "puuuuta" matches "puta". A doubled letter in the list entry
  ("nigger", "kill") must stay doubled, otherwise "Niger" would match "nigger".

Only whole words match, so innocent words that merely contain a listed one ("Scunthorpe",
"computo", "class") are accepted. Multi-word entries are separated by any run of non-letters.
To extend the list add lowercase, accent-free entries below.
"""

import re
import unicodedata
from itertools import groupby

WORDS_ES = (
    "puta",
    "putas",
    "puto",
    "putos",
    "hijueputa",
    "hijoputa",
    "malparido",
    "malparida",
    "gonorrea",
    "maricon",
    "maricones",
    "sudaca",
    "matate",
)
WORDS_EN = (
    "nigger",
    "niggers",
    "nigga",
    "faggot",
    "faggots",
    "kike",
    "spic",
    "chink",
    "tranny",
    "retard",
    "retards",
    "cunt",
    "cunts",
    "kill yourself",
)

_LEET = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "@": "a"})


def _normalise(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    unaccented = "".join(c for c in decomposed if not unicodedata.combining(c))
    return unaccented.lower().translate(_LEET)


def _pattern(entry: str) -> str:
    def stretchable(word: str) -> str:
        return "".join(
            f"{letter}{{2,}}" if len(list(run)) > 1 else f"{letter}+"
            for letter, run in groupby(word)
        )

    return "[^a-z]+".join(stretchable(word) for word in entry.split())


class WordlistTextFilter:
    def __init__(self, entries: tuple[str, ...] = WORDS_ES + WORDS_EN) -> None:
        alternatives = "|".join(_pattern(entry) for entry in entries)
        self._banned = re.compile(rf"(?<![a-z])(?:{alternatives})(?![a-z])")

    def allows(self, text: str) -> bool:
        return self._banned.search(_normalise(text)) is None
