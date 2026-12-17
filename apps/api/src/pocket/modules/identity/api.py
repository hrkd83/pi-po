from fastapi import APIRouter, Request

from . import service
from .auth import ActorSession
from .schemas import EmployeeList, EmployeeResponse, SuspensionRequest

router = APIRouter(tags=["identity"])


@router.get("/directory", response_model=EmployeeList, response_model_exclude_unset=True)
async def directory(request: Request, identity: ActorSession, q: str | None = None):
    return await service.directory(
        identity, request.query_params.getlist("q") or ([q] if q is not None else [])
    )


@router.get("/admin/users", response_model=EmployeeList, response_model_exclude_unset=True)
async def admin_users(identity: ActorSession):
    return await service.admin_users(identity)


@router.patch("/admin/users/{id}", response_model=EmployeeResponse, response_model_exclude_unset=True)
async def set_user_suspension(identity: ActorSession, id: str, payload: SuspensionRequest):
    return await service.set_user_suspension(
        identity, id, payload.model_dump(by_alias=True, exclude_unset=True)
    )
