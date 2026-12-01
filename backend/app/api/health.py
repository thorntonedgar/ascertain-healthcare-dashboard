"""Health and readiness probe endpoints."""

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import check_db_health, get_db
from app.core.redis_client import check_redis_health, redis_enabled

router = APIRouter(tags=["Health"])


@router.get("/health")
async def health_check() -> dict[str, str]:
    """Liveness health-check endpoint."""
    return {"status": "ok"}


@router.get("/health/ready")
async def readiness_check(
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Readiness probe verifying PostgreSQL and Redis connectivity."""
    healthy = await check_db_health(db)
    redis_ok, queue_depth = await check_redis_health()
    if not healthy:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {
            "status": "degraded",
            "database": "unreachable",
            "redis": "connected" if redis_ok else ("unavailable" if redis_enabled() else "disabled"),
        }
    return {
        "status": "ok",
        "database": "connected",
        "redis": "connected" if redis_ok else ("unavailable" if redis_enabled() else "disabled"),
        "queue_depth": queue_depth,
    }
