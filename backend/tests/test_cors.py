from httpx import ASGITransport, AsyncClient

from app.config import Settings
from app.main import create_app


async def test_cors_allows_configured_origin_only() -> None:
    settings = Settings(
        database_url="postgresql+asyncpg://user:pass@localhost:5432/test",
        ip_hash_secret="a-long-enough-secret-value",
        cors_origins=["http://localhost:5173"],
    )
    app = create_app(settings)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        allowed = await client.get("/health", headers={"Origin": "http://localhost:5173"})
        denied = await client.get("/health", headers={"Origin": "http://evil.test"})

    assert allowed.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "access-control-allow-origin" not in denied.headers
