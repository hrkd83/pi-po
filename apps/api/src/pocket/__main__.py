import uvicorn

from .platform.config import settings
from .platform.logging import configure_logging

if __name__ == "__main__":
    configure_logging(settings.log_level)
    uvicorn.run("pocket.main:app", host="0.0.0.0", port=settings.port, log_config=None, access_log=False)
