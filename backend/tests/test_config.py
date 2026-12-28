import pytest
from pydantic import ValidationError

from app.config import Settings

DB_URL = "postgresql+asyncpg://user:db-password-value@localhost:5432/test"
SECRET = "a-long-enough-secret-value"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (
        "DATABASE_URL",
        "IP_HASH_SECRET",
        "CORS_ORIGINS",
        "TRUSTED_PROXY_HOPS",
        "NOTE_INTERVAL_SECONDS",
        "NOTES_PER_HOUR",
        "REPORTS_PER_HOUR",
        "STAMPS_PER_HOUR",
        "LIKES_PER_HOUR",
    ):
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


def test_abuse_guard_defaults_and_env_overrides(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(database_url=DB_URL, ip_hash_secret=SECRET, _env_file=None)

    assert settings.trusted_proxy_hops == 0
    assert settings.note_interval_seconds == 30
    assert settings.notes_per_hour == 10
    assert settings.reports_per_hour == 20

    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "1")
    monkeypatch.setenv("NOTE_INTERVAL_SECONDS", "60")
    monkeypatch.setenv("NOTES_PER_HOUR", "5")
    monkeypatch.setenv("REPORTS_PER_HOUR", "7")
    overridden = Settings(database_url=DB_URL, ip_hash_secret=SECRET, _env_file=None)
    assert overridden.trusted_proxy_hops == 1
    assert overridden.note_interval_seconds == 60
    assert overridden.notes_per_hour == 5
    assert overridden.reports_per_hour == 7


def test_stamp_limit_defaults_and_still_reads_the_old_likes_setting(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def settings(**values: int) -> Settings:
        return Settings(database_url=DB_URL, ip_hash_secret=SECRET, _env_file=None, **values)

    assert settings().stamps_per_hour == 60

    monkeypatch.setenv("LIKES_PER_HOUR", "7")  # what deployments set before stamps existed
    assert settings().stamps_per_hour == 7
    assert settings(likes_per_hour=3).stamps_per_hour == 3
    monkeypatch.setenv("STAMPS_PER_HOUR", "5")
    assert settings().stamps_per_hour == 5  # the new name wins over the old one
    assert settings(stamps_per_hour=4).stamps_per_hour == 4


def test_retention_defaults_and_env_overrides(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(database_url=DB_URL, ip_hash_secret=SECRET, _env_file=None)

    assert settings.retention_days == 30
    assert settings.retention_scrub_interval_seconds == 3600

    monkeypatch.setenv("RETENTION_DAYS", "7")
    monkeypatch.setenv("RETENTION_SCRUB_INTERVAL_SECONDS", "60")
    overridden = Settings(database_url=DB_URL, ip_hash_secret=SECRET, _env_file=None)
    assert overridden.retention_days == 7
    assert overridden.retention_scrub_interval_seconds == 60


@pytest.mark.parametrize("name", ["retention_days", "retention_scrub_interval_seconds"])
@pytest.mark.parametrize("value", [0, -1])
def test_rejects_non_positive_retention_settings(name: str, value: int) -> None:
    with pytest.raises(ValidationError) as exc_info:
        Settings(database_url=DB_URL, ip_hash_secret=SECRET, **{name: value})

    assert [error["loc"] for error in exc_info.value.errors()] == [(name,)]


@pytest.mark.parametrize(
    "name",
    [
        "trusted_proxy_hops",
        "note_interval_seconds",
        "notes_per_hour",
        "reports_per_hour",
        "stamps_per_hour",
    ],
)
def test_rejects_negative_hops_and_non_positive_limits(name: str) -> None:
    with pytest.raises(ValidationError) as exc_info:
        Settings(database_url=DB_URL, ip_hash_secret=SECRET, **{name: -1})

    assert [error["loc"] for error in exc_info.value.errors()] == [(name,)]
