import pytest
from pydantic import ValidationError

from app.config import Settings

DB_URL = "postgresql+asyncpg://user:db-password-value@localhost:5432/test"
SECRET = "a-long-enough-secret-value"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("DATABASE_URL", "IP_HASH_SECRET", "CORS_ORIGINS"):
        monkeypatch.delenv(name, raising=False)


def test_requires_database_url_and_secret() -> None:
    with pytest.raises(ValidationError) as exc_info:
        Settings(_env_file=None)

    missing = {error["loc"][0] for error in exc_info.value.errors()}
    assert missing == {"database_url", "ip_hash_secret"}


def test_reads_env_and_defaults_cors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", DB_URL)
    monkeypatch.setenv("IP_HASH_SECRET", SECRET)

    settings = Settings(_env_file=None)

    assert settings.database_url.get_secret_value() == DB_URL
    assert settings.ip_hash_secret.get_secret_value() == SECRET
    assert settings.cors_origins == ["http://localhost:5173"]

    monkeypatch.setenv("CORS_ORIGINS", '["http://a.test"]')
    assert Settings(_env_file=None).cors_origins == ["http://a.test"]


def test_rejects_too_short_secret() -> None:
    with pytest.raises(ValidationError) as exc_info:
        Settings(database_url=DB_URL, ip_hash_secret="short")

    assert [error["loc"] for error in exc_info.value.errors()] == [("ip_hash_secret",)]


def test_repr_does_not_leak_secrets() -> None:
    settings = Settings(database_url=DB_URL, ip_hash_secret=SECRET)

    for text in (repr(settings), str(settings)):
        assert SECRET not in text
        assert "db-password-value" not in text
