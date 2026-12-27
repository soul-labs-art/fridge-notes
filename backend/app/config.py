from functools import lru_cache

from pydantic import AliasChoices, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration, read from environment variables."""

    model_config = SettingsConfigDict(extra="ignore")

    database_url: SecretStr
    ip_hash_secret: SecretStr = Field(min_length=16)
    cors_origins: list[str] = ["http://localhost:5173"]
    # Reverse proxies in front of the API whose X-Forwarded-For entries are trusted; 0 trusts none.
    trusted_proxy_hops: int = Field(default=0, ge=0)
    note_interval_seconds: int = Field(default=30, ge=1)
    notes_per_hour: int = Field(default=10, ge=1)
    reports_per_hour: int = Field(default=20, ge=1)
    # Called LIKES_PER_HOUR before likes became stamps; deployments that set it keep working.
    stamps_per_hour: int = Field(
        default=60, ge=1, validation_alias=AliasChoices("stamps_per_hour", "likes_per_hour")
    )
    share_renderer_url: str = ""
    public_origin: str = "http://localhost:5173"
    # Who pinned or reported is forgotten after this many days; notes themselves are kept forever.
    retention_days: int = Field(default=30, ge=1)
    retention_scrub_interval_seconds: int = Field(default=3600, ge=1)


@lru_cache
def get_settings() -> Settings:
    return Settings()
