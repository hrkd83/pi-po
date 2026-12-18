import os
from collections.abc import Callable
from pathlib import Path

from starlette.exceptions import HTTPException
from starlette.responses import PlainTextResponse, Response
from starlette.staticfiles import StaticFiles
from starlette.types import Scope


class AppAssets(StaticFiles):
    def __init__(self, directory: Path, fallback: Callable[[str], bool], missing_message: str) -> None:
        super().__init__(directory=directory, html=True, check_dir=False)
        self.app_directory = directory
        self.fallback = fallback
        self.missing_message = missing_message

    def _is_screen(self, path: str, scope: Scope) -> bool:
        # StaticFiles uses native separators. Only URL slashes should separate screen names.
        if os.sep != "/" and os.sep in scope["path"]:
            return False
        return self.fallback(path.replace(os.sep, "/"))

    async def get_response(self, path: str, scope: Scope) -> Response:
        if not self.app_directory.is_dir():
            if path == "index.html" or path == "." or self._is_screen(path, scope):
                return PlainTextResponse(self.missing_message, status_code=503)
            raise HTTPException(status_code=404)
        served_index = path in {".", "index.html"}
        try:
            response = await super().get_response(path, scope)
        except HTTPException as error:
            if error.status_code != 404 or not self._is_screen(path, scope):
                raise
            response = await super().get_response("index.html", scope)
            served_index = True
        if served_index or response.headers.get("content-type", "").startswith("text/html"):
            response.headers["Cache-Control"] = "no-cache"
        return response

    async def check_config(self) -> None:
        # The API and OpenAPI generator can run before the Expo Web preview is built.
        return None
