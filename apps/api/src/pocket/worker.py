import asyncio
import logging
import signal

import asyncpg
import httpx
import structlog

from .modules.identity.auth import prune_expired
from .modules.notifications.apns import APNs
from .modules.notifications.delivery import deliver_one
from .platform.config import settings
from .platform.db import close_pool, open_pool
from .platform.logging import configure_logging

logger = structlog.get_logger(__name__)


async def process(stop: asyncio.Event, provider: APNs | None) -> None:
    logger.info("worker_started", push_delivery=settings.apns_environment if provider else "not_configured")
    loop = asyncio.get_running_loop()
    next_prune = 0
    while not stop.is_set():
        if loop.time() >= next_prune:
            next_prune = loop.time() + 60
            try:
                await prune_expired()
            except (asyncpg.PostgresError, OSError, TimeoutError) as error:
                logger.warning("expired_session_cleanup_failed", error_type=type(error).__name__)
        if provider:
            try:
                if await deliver_one(provider):
                    continue
            except (asyncpg.PostgresError, OSError, TimeoutError) as error:
                logger.warning("push_worker_failed", error_type=type(error).__name__)
        try:
            await asyncio.wait_for(stop.wait(), timeout=1 if provider else 60)
        except TimeoutError:
            pass


async def run() -> None:
    # HTTP client tracing includes the APNs device token in the URL and may
    # include message headers at DEBUG. Use our own redacted delivery logs.
    for namespace in ("httpx", "httpcore", "hpack", "h2"):
        logging.getLogger(namespace).setLevel(logging.WARNING)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop.set)
    await open_pool()
    try:
        if not settings.apns_enabled:
            await process(stop, None)
            return
        async with httpx.AsyncClient(http1=False, http2=True, trust_env=False) as client:
            await process(stop, APNs(client, settings))
    finally:
        await close_pool()


if __name__ == "__main__":
    configure_logging(settings.log_level)
    asyncio.run(run())
