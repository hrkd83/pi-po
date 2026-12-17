from fastapi import APIRouter, Request

from ...platform.schemas import Success
from ..identity.auth import ActorSession
from . import service
from .schemas import (
    GroupCreate,
    GroupDetails,
    GroupList,
    GroupMembers,
    GroupName,
    GroupResponse,
    MarkMessageRead,
    MessagePage,
    SendMessage,
    SendMessageResult,
)

router = APIRouter(tags=["chat"])


@router.get("/groups", response_model=GroupList, response_model_exclude_unset=True)
async def list_groups(identity: ActorSession):
    return await service.list_groups(identity)


@router.post("/groups", response_model=GroupResponse, response_model_exclude_unset=True)
async def create_group(identity: ActorSession, payload: GroupCreate):
    return await service.create_group(identity, payload.model_dump(by_alias=True, exclude_unset=True))


@router.get("/groups/{id}", response_model=GroupDetails, response_model_exclude_unset=True)
async def group_details(identity: ActorSession, id: str):
    return await service.group_details(identity, id)


@router.patch("/groups/{id}", response_model=GroupResponse, response_model_exclude_unset=True)
async def rename_group(identity: ActorSession, id: str, payload: GroupName):
    return await service.rename_group(identity, id, payload.model_dump(by_alias=True, exclude_unset=True))


@router.get("/groups/{id}/messages", response_model=MessagePage, response_model_exclude_unset=True)
async def group_messages(
    request: Request, identity: ActorSession, id: str, before: str | None = None, after: str | None = None
):
    return await service.group_messages(
        identity,
        id,
        {
            "before": request.query_params.getlist("before") or ([before] if before else []),
            "after": request.query_params.getlist("after") or ([after] if after else []),
        },
    )


@router.post("/groups/{id}/messages", response_model=SendMessageResult, response_model_exclude_unset=True)
async def send_group_message(identity: ActorSession, id: str, payload: SendMessage):
    return await service.send_group_message(
        identity, id, payload.model_dump(by_alias=True, exclude_unset=True)
    )


@router.post("/groups/{id}/read", response_model=Success, response_model_exclude_unset=True)
async def mark_group_read(identity: ActorSession, id: str, payload: MarkMessageRead):
    return await service.mark_group_read(identity, id, payload.model_dump(by_alias=True, exclude_unset=True))


@router.put("/groups/{id}/members", response_model=GroupResponse, response_model_exclude_unset=True)
async def replace_group_members(identity: ActorSession, id: str, payload: GroupMembers):
    return await service.replace_group_members(
        identity, id, payload.model_dump(by_alias=True, exclude_unset=True)
    )


@router.post("/groups/{id}/leave", response_model=Success, response_model_exclude_unset=True)
async def leave_group(identity: ActorSession, id: str):
    return await service.leave_group(identity, id)
