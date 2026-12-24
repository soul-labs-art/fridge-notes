"""Serve the private Railway network over IPv6 and accept IPv4 on the same port."""

import os
import socket

import uvicorn


def main() -> None:
    port = int(os.environ.get("PORT", "8000"))
    config = uvicorn.Config(
        "app.main:create_app",
        factory=True,
        proxy_headers=False,
        ws_max_size=1024,
    )
    with socket.create_server(
        ("::", port), family=socket.AF_INET6, dualstack_ipv6=True
    ) as listener:
        uvicorn.Server(config).run(sockets=[listener])


if __name__ == "__main__":
    main()
