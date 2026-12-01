"""FastAPI application entrypoint and lifecycle management."""

import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import agents, health, notes, patients
from app.core.config import get_settings
from app.core.database import Base, async_session_factory, engine
from app.core.exceptions import register_exception_handlers
from app.core.logging import RequestLoggingMiddleware, configure_logging
from app.services.seed import seed_database_if_empty

logger = logging.getLogger("ascertain.lifecycle")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None]:
    """Initialize schema and seed sample clinical data on startup."""
    settings = get_settings()
    if settings.auto_migrate:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    if settings.seed_patient_count > 0:
        async with async_session_factory() as session:
            seeded = await seed_database_if_empty(session, count=settings.seed_patient_count)
            if seeded:
                logger.info(
                    "Seeded clinical database",
                    extra={"extra_fields": {"patients_created": seeded}},
                )
    yield


def create_app(*, enable_lifespan: bool = True) -> FastAPI:
    """Create and configure the FastAPI application."""
    settings = get_settings()
    configure_logging(settings.log_level)

    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="Production Healthcare Patient Management & Clinical Telemetry API",
        lifespan=lifespan if enable_lifespan else None,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(RequestLoggingMiddleware)

    register_exception_handlers(app)

    app.include_router(health.router)
    app.include_router(patients.router)
    app.include_router(notes.router)
    app.include_router(agents.router)

    return app


app = create_app()
