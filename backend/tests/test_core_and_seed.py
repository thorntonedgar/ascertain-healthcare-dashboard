"""Tests for seeder idempotency, database health fallback, and logging utilities."""

import logging
from unittest.mock import AsyncMock, MagicMock, patch

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.database import check_db_health
from app.core.logging import JsonFormatter
from app.services import summary_service
from app.services.seed import seed_database_if_empty


async def test_seed_database_idempotent(db_session: AsyncSession) -> None:
    created = await seed_database_if_empty(db_session, count=25)
    assert created == 25

    # Second call is a no-op
    created_again = await seed_database_if_empty(db_session, count=25)
    assert created_again == 0


async def test_readiness_unhealthy_database(client: AsyncClient) -> None:
    with patch("app.api.health.check_db_health", new=AsyncMock(return_value=False)):
        res = await client.get("/health/ready")
        assert res.status_code == 503
        assert res.json()["status"] == "degraded"
        assert res.json()["database"] == "unreachable"


async def test_check_db_health_handles_exception() -> None:
    broken_session = AsyncMock(spec=AsyncSession)
    broken_session.execute.side_effect = RuntimeError("connection refused")
    assert await check_db_health(broken_session) is False


def test_json_formatter_with_extra_and_exception() -> None:
    formatter = JsonFormatter()
    try:
        raise ValueError("boom")
    except ValueError:
        import sys

        record = logging.LogRecord(
            name="test",
            level=logging.ERROR,
            pathname=__file__,
            lineno=1,
            msg="failed",
            args=(),
            exc_info=sys.exc_info(),
        )
        record.extra_fields = {"request_id": "req-123"}
        output = formatter.format(record)
        assert '"request_id": "req-123"' in output
        assert '"exception":' in output


async def test_http_llm_helpers_mocked() -> None:
    """Cover _call_gemini and _call_openai HTTP serialization."""
    mock_resp = MagicMock()
    mock_resp.raise_for_status.return_value = None
    mock_resp.json.return_value = {"candidates": [{"content": {"parts": [{"text": "Gemini reply"}]}}]}

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.__aexit__.return_value = None
    mock_client.post.return_value = mock_resp

    cfg = Settings(gemini_api_key="k", openai_api_key="k")
    with patch("app.services.summary_service.httpx.AsyncClient", return_value=mock_client):
        text, model = await summary_service._call_gemini("prompt", cfg)
        assert text == "Gemini reply"
        assert model == cfg.gemini_model

    mock_resp.json.return_value = {"choices": [{"message": {"content": "OpenAI reply"}}]}
    with patch("app.services.summary_service.httpx.AsyncClient", return_value=mock_client):
        text, model = await summary_service._call_openai("prompt", cfg)
        assert text == "OpenAI reply"
        assert model == cfg.openai_model

    mock_resp.json.return_value = {"content": [{"text": "Claude reply"}]}
    with patch("app.services.summary_service.httpx.AsyncClient", return_value=mock_client):
        text, model = await summary_service._call_anthropic("prompt", cfg)
        assert text == "Claude reply"
        assert model == cfg.anthropic_model


async def test_request_logging_middleware_unhandled_exception() -> None:
    """Verify middleware logs and re-raises unhandled exceptions."""
    import pytest
    from fastapi import FastAPI
    from httpx import ASGITransport

    from app.core.logging import RequestLoggingMiddleware

    mini = FastAPI()
    mini.add_middleware(RequestLoggingMiddleware)

    @mini.get("/boom")
    async def _boom() -> dict[str, str]:
        raise RuntimeError("unexpected failure")

    transport = ASGITransport(app=mini, raise_app_exceptions=True)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        with pytest.raises(RuntimeError, match="unexpected failure"):
            await c.get("/boom")
