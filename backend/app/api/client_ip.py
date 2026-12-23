import ipaddress

from starlette.requests import HTTPConnection


def client_ip(request: HTTPConnection, trusted_proxy_hops: int) -> str:
    """The visitor's IP: the socket peer, or with trusted proxies the X-Forwarded-For entry
    `trusted_proxy_hops` positions from the right (each trusted proxy appends the address it saw,
    so everything further left is client-controlled and never trusted)."""
    if trusted_proxy_hops > 0:
        entries = [
            entry.strip()
            for header in request.headers.getlist("x-forwarded-for")
            for entry in header.split(",")
        ]
        if len(entries) >= trusted_proxy_hops:
            try:
                return str(ipaddress.ip_address(entries[-trusted_proxy_hops]))
            except ValueError:
                pass  # not an address: fall back to the peer rather than hash garbage
    return request.client.host if request.client else "unknown"
