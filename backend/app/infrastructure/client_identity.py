import hashlib
import hmac


class HmacClientIdentity:
    """HMAC-SHA256 of the client IP under a server-side secret.

    The same IP always maps to the same hash (so limits and reports can be counted per visitor),
    but the IP cannot be recovered or guessed from the hash without the secret.
    """

    def __init__(self, secret: bytes) -> None:
        self._secret = secret

    def hash(self, ip: str) -> bytes:
        return hmac.new(self._secret, ip.encode(), hashlib.sha256).digest()
