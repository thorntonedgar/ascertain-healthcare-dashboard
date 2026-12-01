"""Application settings loaded from environment variables."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed application configuration."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Ascertain Health API"
    app_version: str = "1.0.0"
    app_env: str = "development"
    log_level: str = "INFO"

    database_url: str = "postgresql+asyncpg://ascertain:ascertain_dev_password@localhost:5432/ascertain_health"
    # Empty string turns Redis off: summaries aren't cached, agent jobs run inline in
    # the request, and the live-updates stream tells the browser to stop listening.
    # The low-cost Cloud Run deploy runs this way.
    redis_url: str = "redis://localhost:6379/0"
    redis_queue_key: str = "ascertain:agent_queue"
    redis_events_channel: str = "ascertain:agent_events"
    summary_cache_ttl_seconds: int = 300
    cors_origins: str = "http://localhost:5173,http://localhost:3000,http://localhost:8080"

    seed_patient_count: int = 120
    auto_migrate: bool = True

    llm_provider: str = "auto"  # auto | gemini | anthropic | openai | deterministic
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-sonnet-4-6"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    llm_timeout_seconds: float = 20.0

    @property
    def cors_origin_list(self) -> list[str]:
        """Parse comma-separated CORS origins."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
