"""Dedicated Redis queue worker processing asynchronous AI clinical agent tasks."""

import asyncio
import logging
import signal

from app.core.config import get_settings
from app.core.database import async_session_factory
from app.core.logging import configure_logging
from app.core.redis_client import dequeue_agent_job
from app.services.agent_service import process_agent_task

logger = logging.getLogger("ascertain.worker")


async def run_worker_loop(stop_event: asyncio.Event) -> None:
    """Continuously pull agent task IDs from Redis and process them."""
    logger.info("Ascertain AI Agent Worker started; listening on Redis queue")
    while not stop_event.is_set():
        try:
            task_id = await dequeue_agent_job(timeout_seconds=3)
            if not task_id:
                continue

            logger.info(
                "Dequeued clinical agent job",
                extra={"extra_fields": {"task_id": task_id}},
            )
            async with async_session_factory() as session:
                completed = await process_agent_task(session, task_id)
                logger.info(
                    "Finished clinical agent job",
                    extra={
                        "extra_fields": {
                            "task_id": task_id,
                            "status": completed.status,
                            "source": completed.source,
                            "model": completed.model,
                            "confidence": completed.confidence_score,
                        }
                    },
                )
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.warning(
                "Worker loop encountered transient error; retrying in 2s",
                extra={"extra_fields": {"error": str(exc)}},
            )
            await asyncio.sleep(2)
    logger.info("Ascertain AI Agent Worker shut down cleanly")


def main() -> None:
    """Entrypoint for `python -m app.worker`."""
    settings = get_settings()
    configure_logging(settings.log_level)

    stop_event = asyncio.Event()
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)

    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop_event.set)

    try:
        loop.run_until_complete(run_worker_loop(stop_event))
    finally:
        loop.close()


if __name__ == "__main__":
    main()
