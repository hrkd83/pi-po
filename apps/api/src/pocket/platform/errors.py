from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from fastapi.encoders import jsonable_encoder
from starlette.responses import JSONResponse
from structlog.contextvars import get_contextvars

ERROR_CODES = {
    400: "INVALID_REQUEST",
    401: "AUTH_REQUIRED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    413: "PAYLOAD_TOO_LARGE",
    429: "RATE_LIMITED",
    500: "INTERNAL_ERROR",
    503: "SERVICE_UNAVAILABLE",
}


class HttpError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def utc_timestamp(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def json_response(value: Any, status_code: int = 200, *, media_type: str | None = None) -> JSONResponse:
    return JSONResponse(
        jsonable_encoder(value, custom_encoder={datetime: utc_timestamp}),
        status_code=status_code,
        media_type=media_type,
    )


def error_response(path: str, status: int, message: str) -> JSONResponse:
    if path == "/scim/v2" or path.startswith("/scim/v2/"):
        return json_response(
            {
                "schemas": ["urn:ietf:params:scim:api:messages:2.0:Error"],
                "status": str(status),
                "detail": message,
            },
            status,
            media_type="application/scim+json",
        )
    return json_response(
        {
            "error": message,
            "code": ERROR_CODES.get(status, "REQUEST_FAILED"),
            "requestId": get_contextvars().get("request_id") or str(uuid4()),
        },
        status,
    )
