from fastapi import APIRouter

from ..identity.auth import ActorSession
from . import service
from .schemas import (
    AnswerRequest,
    AnswerResult,
    IncidentUpdateRequest,
    MarkReadRequest,
    NoticeList,
    NoticePublication,
    NoticeStatus,
    PublishRequest,
    ReadReceipt,
    ReminderResult,
    RemindRequest,
)

router = APIRouter(tags=["announcements"])


@router.get("/alerts", response_model=NoticeList, response_model_exclude_unset=True)
async def employee_alerts(identity: ActorSession):
    return await service.employee_alerts(identity)


@router.get("/admin/alerts", response_model=NoticeList, response_model_exclude_unset=True)
async def admin_alerts(identity: ActorSession):
    return await service.admin_alerts(identity)


@router.post("/alerts", response_model=NoticePublication, response_model_exclude_unset=True)
async def publish_alert(identity: ActorSession, payload: PublishRequest):
    return await service.publish_alert(identity, payload.model_dump(by_alias=True, exclude_unset=True))


@router.post("/alerts/{id}/updates", response_model=NoticePublication, response_model_exclude_unset=True)
async def post_incident_update(identity: ActorSession, id: str, payload: IncidentUpdateRequest):
    return await service.post_incident_update(
        identity, id, payload.model_dump(by_alias=True, exclude_unset=True)
    )


@router.post("/alerts/{id}/read", response_model=ReadReceipt, response_model_exclude_unset=True)
async def mark_alert_read(identity: ActorSession, id: str, payload: MarkReadRequest | None = None):
    return await service.mark_alert_read(
        identity, id, payload.model_dump(by_alias=True, exclude_unset=True) if payload else None
    )


@router.get("/alerts/{id}/status", response_model=NoticeStatus, response_model_exclude_unset=True)
async def alert_status(identity: ActorSession, id: str):
    return await service.alert_status(identity, id)


@router.post("/alerts/{id}/remind", response_model=ReminderResult, response_model_exclude_unset=True)
async def remind_alert(identity: ActorSession, id: str, payload: RemindRequest | None = None):
    return await service.remind_alert(
        identity, id, payload.model_dump(by_alias=True, exclude_unset=True) if payload else None
    )


@router.post("/alerts/{id}/answer", response_model=AnswerResult, response_model_exclude_unset=True)
async def answer_alert(identity: ActorSession, id: str, payload: AnswerRequest):
    return await service.answer_alert(identity, id, payload.model_dump(by_alias=True, exclude_unset=True))
