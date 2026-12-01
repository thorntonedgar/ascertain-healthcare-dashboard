"""Async Redis client for clinical summary caching and agent task queuing."""

import json
import logging
from typing import Any

import redis.asyncio as aioredis

from app.core.config import get_settings

logger = logging.getLogger("ascertain.redis")

_redis_pool: aioredis.Redis | None = None


class RedisDisabledError(RuntimeError):
    """Raised when code asks for Redis but REDIS_URL is empty."""


def redis_enabled() -> bool:
    """True when a Redis URL is configured."""
    return bool(get_settings().redis_url.strip())


def get_redis_client() -> aioredis.Redis:
    """Return shared async Redis client (raises RedisDisabledError if Redis is off)."""
    if not redis_enabled():
        raise RedisDisabledError("Redis is disabled (REDIS_URL is empty)")
    global _redis_pool
    if _redis_pool is None:
        settings = get_settings()
        _redis_pool = aioredis.from_url(
            settings.redis_url,
            encoding="utf-8",
            decode_responses=True,
            socket_connect_timeout=1.5,
            socket_timeout=2.0,
        )
    return _redis_pool


async def check_redis_health() -> tuple[bool, int]:
    """Ping Redis and return (is_healthy, queue_depth)."""
    if not redis_enabled():
        return False, 0
    try:
        client = get_redis_client()
        await client.ping()
        settings = get_settings()
        depth = int(await client.llen(settings.redis_queue_key))
        return True, depth
    except Exception:
        return False, 0


async def cache_get_json(key: str) -> dict[str, Any] | None:
    """Fetch a JSON document from Redis cache; return None on miss or error."""
    if not redis_enabled():
        return None
    try:
        raw = await get_redis_client().get(key)
        if raw is None:
            return None
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


async def cache_set_json(key: str, value: dict[str, Any], ttl_seconds: int) -> None:
    """Store a JSON document in Redis cache with TTL."""
    if not redis_enabled():
        return
    try:
        await get_redis_client().set(key, json.dumps(value, default=str), ex=ttl_seconds)
    except Exception as exc:
        logger.debug("Redis cache write skipped: %s", exc)


async def cache_delete(key: str) -> None:
    """Invalidate a cached key (or pattern if wildcard '*' is present)."""
    if not redis_enabled():
        return
    try:
        client = get_redis_client()
        if "*" in key:
            keys = [k async for k in client.scan_iter(match=key)]
            if keys:
                await client.delete(*keys)
        else:
            await client.delete(key)
    except Exception as exc:
        logger.debug("Redis cache delete skipped: %s", exc)


async def enqueue_agent_job(task_id: str) -> bool:
    """Push an agent task ID onto the Redis FIFO work queue."""
    if not redis_enabled():
        return False
    try:
        settings = get_settings()
        await get_redis_client().rpush(settings.redis_queue_key, task_id)
        return True
    except Exception as exc:
        logger.warning("Redis enqueue unavailable (falling back to inline execution): %s", exc)
        return False


async def dequeue_agent_job(timeout_seconds: int = 5) -> str | None:
    """Blocking-pop the next agent task ID from the Redis queue."""
    settings = get_settings()
    result = await get_redis_client().blpop([settings.redis_queue_key], timeout=timeout_seconds)
    if result is None:
        return None
    _, task_id = result
    return str(task_id)


async def publish_agent_event(event: dict[str, Any]) -> None:
    """Publish a real-time agent lifecycle event to Redis Pub/Sub for SSE clients."""
    if not redis_enabled():
        return
    try:
        settings = get_settings()
        await get_redis_client().publish(
            settings.redis_events_channel,
            json.dumps(event, default=str),
        )
    except Exception as exc:
        logger.debug("Redis publish skipped: %s", exc)
