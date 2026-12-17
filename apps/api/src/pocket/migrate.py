import asyncio

from alembic import command
from alembic.config import Config

from .pilot import bootstrap, requested_pilot
from .platform.config import BACKEND_DIR


def migrate() -> None:
    pilot = requested_pilot()
    config = Config()
    config.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    command.upgrade(config, "head")
    if pilot:
        asyncio.run(bootstrap(pilot))


if __name__ == "__main__":
    migrate()
