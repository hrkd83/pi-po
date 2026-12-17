from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field, StrictStr

from ... import PRODUCT_NAME
from ...platform.config import settings
from ...platform.errors import HttpError
from ...platform.schemas import Success, WireModel
from ..identity.auth import require_app_session
from ..identity.service import authorized
from .repository import register_device, unregister_device

router = APIRouter(prefix="/notifications", tags=["notifications"])


class PushDevice(WireModel):
    platform: Literal["ios"]
    # APNs tokens have variable length. Only raw hex data is accepted, never an Expo token or URL.
    token: StrictStr = Field(pattern=r"^(?:[a-fA-F0-9]{2}){16,256}$", repr=False)


class PushRegistration(Success):
    configured: bool


@router.post("/device", response_model=PushRegistration)
async def register(request: Request, payload: PushDevice):
    session = await require_app_session(request)
    if settings.apns_enabled:
        async with authorized(session.user) as (conn, actor):
            # An explicit logout between authentication and token rotation must win.
            if not await conn.fetchval(
                """select true from pocket_sessions where token_hash = $1 and user_id = $2
                and expires_at > now() for share""",
                session.token_hash,
                actor["id"],
            ):
                raise HttpError(401, f"{PRODUCT_NAME}にログインしてください。")
            await register_device(conn, actor["id"], session.token_hash, payload.token.lower())
    return {"ok": True, "configured": settings.apns_enabled}


@router.delete("/device", response_model=Success)
async def unregister(request: Request):
    session = await require_app_session(request)
    async with authorized(session.user) as (conn, actor):
        await unregister_device(conn, session.token_hash, revoked_user=actor["id"])
    return {"ok": True}
