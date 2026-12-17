"""Adopt the Pocket schema from the pre-Alembic application."""

import re
from pathlib import Path

from alembic import op

revision = "0001_existing_schema"
down_revision = None
branch_labels = None
depends_on = None

BASELINE_SQL = Path(__file__).resolve().parents[2] / "sql"

SCHEMA_STRUCTURE = """
select table_name, column_name, udt_name, is_nullable, column_default, is_identity
from information_schema.columns
where table_schema = $1 and table_name = any($2::text[])
"""


async def upgrade_schema(connection) -> None:
    scripts = [(BASELINE_SQL / name).read_text(encoding="utf-8") for name in ("schema.sql", "auth.sql")]
    table_names = [
        name
        for script in scripts
        for name in re.findall(r"^create table if not exists (\w+)", script, re.MULTILINE)
    ]
    target = await connection.fetchval("select current_schema()")
    existing = await connection.fetch(SCHEMA_STRUCTURE, target, table_names)
    if not existing:
        for script in scripts:
            await connection.execute(script)
        return

    # Check rather than overwrite a deployment that already owns these tables.
    # The reference tables are thrown away when this migration connection closes.
    original_path = await connection.fetchval("show search_path")
    await connection.execute("create temporary table pocket_baseline_marker (id integer)")
    await connection.execute("set local search_path to pg_temp")
    for script in scripts:
        await connection.execute(script)
    reference = await connection.fetch(
        SCHEMA_STRUCTURE, await connection.fetchval("select current_schema()"), table_names
    )
    await connection.fetchval("select set_config('search_path', $1, true)", original_path)
    if {row["table_name"] for row in reference} != set(table_names):
        raise RuntimeError("Could not inspect the reference Pocket schema")
    missing_or_different = set(map(tuple, reference)) - set(map(tuple, existing))
    if missing_or_different:
        columns = ", ".join(sorted(f"{table}.{name}" for table, name, *_ in missing_or_different))
        raise RuntimeError(f"Existing Pocket schema differs from the baseline at: {columns}")


def upgrade() -> None:
    op.get_bind().connection.run_async(upgrade_schema)


def downgrade() -> None:
    raise RuntimeError("The Pocket baseline contains existing data and cannot be downgraded.")
