import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import cast

import asyncpg

from .config import BACKEND_DIR, settings

_pool: asyncpg.Pool | None = None


async def configure_connection(connection: asyncpg.Connection) -> None:
    for datatype in ("json", "jsonb"):
        await connection.set_type_codec(datatype, schema="pg_catalog", encoder=json.dumps, decoder=json.loads)


async def open_pool() -> None:
    global _pool
    _pool = await asyncpg.create_pool(
        dsn=settings.database_url.get_secret_value(),
        min_size=1,
        max_size=settings.pg_pool_max,
        timeout=5,
        command_timeout=12,
        max_inactive_connection_lifetime=30,
        server_settings={
            "statement_timeout": "10000",
            "idle_in_transaction_session_timeout": "15000",
            "TimeZone": "UTC",
        },
        init=configure_connection,
    )


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


def get_pool() -> asyncpg.Pool:
    if _pool is None:
        raise RuntimeError("Database pool has not been started")
    return _pool


@asynccontextmanager
async def transaction() -> AsyncIterator[asyncpg.Connection]:
    async with get_pool().acquire(timeout=5) as connection, connection.transaction():
        # The pool proxy implements the connection API while checked out.
        yield cast(asyncpg.Connection, connection)


async def load_demo_data() -> None:
    if not settings.demo_mode:
        return
    statement = (BACKEND_DIR / "sql" / "demo.sql").read_text(encoding="utf-8")
    async with transaction() as connection:
        await connection.execute("select pg_advisory_xact_lock(184803, 0)")
        await connection.execute(statement)
