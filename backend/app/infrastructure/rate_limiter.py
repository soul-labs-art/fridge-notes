import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta


@dataclass(frozen=True)
class RateRule:
    """At most `limit` actions in any period of `window`."""

    limit: int
    window: timedelta


class SlidingWindowRateLimiter:
    """Applies every rule to the stored history of a client; it keeps no counters of its own."""

    def __init__(self, *rules: RateRule) -> None:
        self._rules = rules

    @property
    def window(self) -> timedelta:
        return max(rule.window for rule in self._rules)

    def retry_after(self, previous: Sequence[datetime], now: datetime) -> int | None:
        wait = timedelta(0)
        for rule in self._rules:
            inside = sorted(t for t in previous if t > now - rule.window)
            if len(inside) >= rule.limit:
                # The next action fits once enough of the oldest ones have left the window.
                leaves_at = inside[len(inside) - rule.limit] + rule.window
                wait = max(wait, leaves_at - now)
        return max(1, math.ceil(wait.total_seconds())) if wait > timedelta(0) else None
