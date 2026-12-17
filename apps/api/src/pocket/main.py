from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from json import JSONDecodeError
from pathlib import Path
from time import perf_counter
from typing import Any
from uuid import uuid4

import asyncpg
import structlog
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from starlette.datastructures import Headers, MutableHeaders
from starlette.exceptions import HTTPException
from starlette.responses import Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from . import PRODUCT_NAME
from .modules.announcements import api as announcements_api
from .modules.chat import api as chat_api
from .modules.identity import api as identity_api
from .modules.identity import auth, scim
from .modules.notifications import api as notifications_api
from .platform.config import settings
from .platform.db import close_pool, get_pool, load_demo_data, open_pool
from .platform.errors import HttpError, error_response
from .platform.schemas import ApiError
from .platform.static import AppAssets

logger = structlog.get_logger(__name__)
SERVER_FAILURE = f"{PRODUCT_NAME}で処理を完了できませんでした。もう一度お試しください。"
INVALID_JSON = "JSONの形式が正しくありません。"
READ_METHODS = {"GET", "HEAD"}
API_BODY_LIMIT = 128 * 1024


class RequestBoundary:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = str(uuid4())
        started_at = perf_counter()
        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(request_id=request_id)
        status = 499

        async def report_response(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                MutableHeaders(scope=message)["X-Request-ID"] = request_id
            await send(message)

        try:
            await self.process_request(scope, receive, report_response)
        finally:
            route = scope.get("route")
            logger.info(
                "http_request",
                method=scope["method"],
                route=getattr(route, "path", None),
                status=status,
                duration_ms=round((perf_counter() - started_at) * 1000, 2),
            )
            structlog.contextvars.clear_contextvars()

    async def process_request(self, scope: Scope, receive: Receive, send: Send) -> None:

        path, method = scope["path"], scope["method"]
        api = path == "/api" or path.startswith("/api/")
        scim_path = path == "/scim/v2" or path.startswith("/scim/v2/")
        request_headers = Headers(scope=scope)
        origin = request_headers.get("origin")
        valid_origin = api and origin in settings.expected_origins
        response_started = False

        async def send_with_headers(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
                headers = MutableHeaders(scope=message)
                headers["Referrer-Policy"] = "no-referrer"
                headers["X-Content-Type-Options"] = "nosniff"
                headers["X-Frame-Options"] = "DENY"
                if api or scim_path:
                    headers["Cache-Control"] = "no-store"
                if valid_origin and origin is not None:
                    headers.add_vary_header("Origin")
                    headers["Access-Control-Allow-Origin"] = origin
                    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
                    headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, PUT, DELETE, OPTIONS"
            await send(message)

        if (
            api
            and method not in READ_METHODS
            and not valid_origin
            and (origin or request_headers.get("sec-fetch-site") == "cross-site")
        ):
            response = error_response(path, 403, "この接続元からの操作は許可されていません。")
            await response(scope, receive, send_with_headers)
            return
        if api and method == "OPTIONS":
            await Response(status_code=204)(scope, receive, send_with_headers)
            return

        downstream_receive = receive
        if api and method not in READ_METHODS:
            body = bytearray()
            while True:
                event = await receive()
                if event["type"] == "http.disconnect":
                    return
                chunk = event.get("body", b"")
                if len(body) + len(chunk) > API_BODY_LIMIT:
                    response = error_response(path, 413, "送信データが大きすぎます。")
                    await response(scope, receive, send_with_headers)
                    return
                body.extend(chunk)
                if not event.get("more_body", False):
                    break

            async def replay_body() -> Message:
                nonlocal downstream_receive
                downstream_receive = receive
                return {"type": "http.request", "body": bytes(body), "more_body": False}

            downstream_receive = replay_body

        async def read_body() -> Message:
            return await downstream_receive()

        try:
            await self.app(scope, read_body, send_with_headers)
        except Exception as error:
            if response_started:
                raise
            # Avoid logging URLs with query data, request bodies, cookies or credentials.
            logger.error("http_request_failed", error_type=type(error).__name__)
            await error_response(path, 500, SERVER_FAILURE)(scope, receive, send_with_headers)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    await open_pool()
    try:
        await load_demo_data()
        await auth.sync_entra_roles()
        yield
    finally:
        await close_pool()


app = FastAPI(
    title=f"{PRODUCT_NAME} API",
    lifespan=lifespan,
    docs_url="/docs" if settings.demo_mode else None,
    openapi_url="/openapi.json" if settings.demo_mode else None,
    redoc_url=None,
)
app.add_middleware(RequestBoundary)
API_ERRORS = {400: {"model": ApiError}, "4XX": {"model": ApiError}, "5XX": {"model": ApiError}}
app.include_router(auth.router, prefix="/api", responses=API_ERRORS)
app.include_router(identity_api.router, prefix="/api", responses=API_ERRORS)
app.include_router(announcements_api.router, prefix="/api", responses=API_ERRORS)
app.include_router(chat_api.router, prefix="/api", responses=API_ERRORS)
app.include_router(notifications_api.router, prefix="/api", responses=API_ERRORS)
app.include_router(scim.router, prefix="/scim/v2")


@app.exception_handler(HttpError)
async def handle_pocket_error(request: Request, error: HttpError) -> Response:
    if request.url.path == "/api/entra/start" and "text/html" in request.headers.get("accept", "").lower():
        return auth.enrollment_failure(request, error)
    return error_response(
        request.url.path, error.status, error.message if error.status < 500 else SERVER_FAILURE
    )


@app.exception_handler(HTTPException)
async def handle_http_error(request: Request, error: HTTPException) -> Response:
    response = error_response(request.url.path, error.status_code, str(error.detail))
    if error.headers:
        response.headers.update(error.headers)
    return response


@app.exception_handler(JSONDecodeError)
async def handle_bad_json(request: Request, _error: JSONDecodeError) -> Response:
    return error_response(request.url.path, 400, INVALID_JSON)


@app.exception_handler(RequestValidationError)
async def handle_validation_error(request: Request, error: RequestValidationError) -> Response:
    message = (
        INVALID_JSON
        if any(item["type"] == "json_invalid" for item in error.errors())
        else "入力値が正しくありません。"
    )
    return error_response(request.url.path, 400, message)


@app.get("/health/live")
async def live() -> dict[str, bool]:
    return {"ok": True}


@app.get("/health", include_in_schema=False)
@app.get("/health/ready")
async def ready() -> dict[str, bool]:
    try:
        async with get_pool().acquire(timeout=1) as conn:
            await conn.fetchval("select 1", timeout=1)
    except (TimeoutError, asyncpg.PostgresError, OSError) as error:
        raise HttpError(503, SERVER_FAILURE) from error
    return {"ok": True}


@app.get("/.well-known/apple-app-site-association", include_in_schema=False)
async def apple_app_site_association() -> dict[str, Any]:
    if not settings.ios_app_ids:
        raise HTTPException(status_code=404)
    return {
        "webcredentials": {"apps": settings.ios_app_ids},
        "applinks": {
            "details": [
                {
                    "appIDs": settings.ios_app_ids,
                    "components": [
                        {"/": "/"},
                        {"/": "/notices/*"},
                        {"/": "/groups"},
                        {"/": "/groups/*"},
                        {"/": "/enroll"},
                    ],
                }
            ]
        },
    }


@app.get("/.well-known/assetlinks.json", include_in_schema=False)
async def android_asset_links() -> list[dict[str, Any]]:
    if not settings.android_app_package or not settings.android_fingerprints:
        raise HTTPException(status_code=404)
    return [
        {
            "relation": [
                "delegate_permission/common.get_login_creds",
                "delegate_permission/common.handle_all_urls",
            ],
            "target": {
                "namespace": "android_app",
                "package_name": settings.android_app_package,
                "sha256_cert_fingerprints": settings.android_fingerprints,
            },
        }
    ]


def employee_screen(path: str) -> bool:
    path = path.rstrip("/")
    return path in {"enroll", "groups"} or (
        not Path(path).suffix and path.startswith(("notices/", "groups/"))
    )


if settings.mobile_preview:
    app.mount(
        "/",
        AppAssets(settings.mobile_directory, employee_screen, "社員アプリが未ビルドです。"),
        name="employee",
    )
