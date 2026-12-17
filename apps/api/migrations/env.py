import asyncio

import asyncpg
from alembic import context
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from pocket.platform.config import settings


def run_migrations(connection):
    context.configure(connection=connection)
    with context.begin_transaction():
        connection.exec_driver_sql("select pg_advisory_xact_lock(184803, 0)")
        context.run_migrations()


async def connect() -> asyncpg.Connection:
    return await asyncpg.connect(
        dsn=settings.database_url.get_secret_value(),
        timeout=5,
        server_settings={"statement_timeout": "30000", "lock_timeout": "10000"},
    )


async def run_online() -> None:
    engine = create_async_engine("postgresql+asyncpg://", async_creator=connect, poolclass=NullPool)
    try:
        async with engine.connect() as connection:
            await connection.run_sync(run_migrations)
    finally:
        await engine.dispose()


if context.is_offline_mode():
    raise RuntimeError("Pocket migrations must run against the target PostgreSQL database.")
asyncio.run(run_online())
