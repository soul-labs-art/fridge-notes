"""T22 (S12): the api container migrates the database itself before it serves."""

import json
import re
import socket
from pathlib import Path
from unittest.mock import MagicMock

import pytest
import uvicorn

from app import serve

DOCKERFILE = Path(__file__).resolve().parents[1] / "Dockerfile"


def command_of(stage: str) -> list[str]:
    text = DOCKERFILE.read_text(encoding="utf-8")
    blocks = re.split(r"(?m)^FROM .* AS ", text)[1:]
    block = next(b for b in blocks if b.startswith(stage + "\n"))
    cmds = re.findall(r"(?m)^CMD (\[.*\])$", block)
    assert len(cmds) == 1, f"one CMD in the {stage} stage"
    command: list[str] = json.loads(cmds[0])
    return command


def test_dev_container_migrates_and_runs_uvicorn() -> None:
    command = command_of("dev")

    assert command[:2] == ["sh", "-c"] and len(command) == 3
    script = command[2]
    assert script.startswith("alembic upgrade head && exec uvicorn app.main:create_app --factory ")
    assert "--host 0.0.0.0 --port 8000" in script
    assert "--no-proxy-headers" in script
    assert "--ws-max-size 1024" in script


def test_runtime_migrates_and_serves_on_the_platform_port(monkeypatch: pytest.MonkeyPatch) -> None:
    assert command_of("runtime") == ["sh", "-c", "alembic upgrade head && exec python -m app.serve"]
    monkeypatch.setenv("PORT", "8123")
    bind = MagicMock()
    run = MagicMock()
    config = uvicorn.Config
    configure = MagicMock(wraps=config)
    monkeypatch.setattr(socket, "create_server", bind)
    monkeypatch.setattr(uvicorn, "Config", configure)
    monkeypatch.setattr(uvicorn.Server, "run", run)
    serve.main()
    configure.assert_called_once_with(
        "app.main:create_app", factory=True, proxy_headers=False, ws_max_size=1024
    )
    bind.assert_called_once_with(("::", 8123), family=socket.AF_INET6, dualstack_ipv6=True)
    run.assert_called_once_with(sockets=[bind.return_value.__enter__.return_value])


def test_only_the_dev_container_reloads() -> None:
    assert "--reload" in command_of("dev")[2]
    assert "--reload" not in command_of("runtime")[2]
