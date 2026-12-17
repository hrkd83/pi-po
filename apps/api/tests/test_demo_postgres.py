"""Run the demo seed repeatedly without changing user-edited chats."""

import asyncio
import os
from urllib.parse import urlsplit
from uuid import uuid4

import asyncpg
import pytest

from pocket.platform.config import BACKEND_DIR


def test_demo_renames_only_the_original_chat():
    dsn = os.environ.get("POCKET_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("Set POCKET_TEST_DATABASE_URL to a disposable local PostgreSQL database")
    assert urlsplit(dsn).hostname in ("127.0.0.1", "::1", "localhost")
    schema = "demo_test_" + uuid4().hex
    sql = BACKEND_DIR / "sql"
    demo = (sql / "demo.sql").read_text(encoding="utf-8")
    name = "pi-po おためし連絡"

    async def scenario():
        conn = await asyncpg.connect(dsn)
        try:
            # Closing the connection rolls back the uncommitted schema and all test data.
            await conn.execute(f"begin; create schema {schema}; set local search_path = {schema}")
            await conn.execute((sql / "schema.sql").read_text(encoding="utf-8"))
            await conn.execute(demo)
            original = await conn.fetchrow("select * from chat_groups")
            assert original and original["name"] == name
            await conn.execute("update chat_groups set name = 'Pocket おためし連絡'")
            await conn.execute(demo)
            assert await conn.fetchrow("select * from chat_groups") == original
            await conn.execute("update chat_groups set name = '営業部'")
            await conn.execute(demo)
            assert await conn.fetchval("select name from chat_groups") == "営業部"
            assert await conn.fetchval("select count(*) from chat_messages") == 1
        finally:
            await conn.close()

    asyncio.run(scenario())
