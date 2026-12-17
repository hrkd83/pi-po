from typing import Literal

from pydantic import StrictStr

from ...platform.schemas import WireDateTime, WireModel

NoticeKind = Literal["incident", "update", "feature"]
IncidentStatus = Literal["investigating", "identified", "monitoring", "resolved"]
NotificationStatus = Literal["not_configured", "no_destination", "queued", "sent", "failed", "cancelled"]


class PublishRequest(WireModel):
    title: StrictStr
    body: StrictStr
    kind: NoticeKind | None = None
    status: IncidentStatus | None = None
    impact: StrictStr | None = None
    workaround: StrictStr | None = None
    next_update_at: StrictStr | None = None
    choices: list[StrictStr] | None = None
    deadline: StrictStr | None = None
    recipient_ids: list[StrictStr] | None = None


class IncidentUpdateRequest(WireModel):
    body: StrictStr
    status: IncidentStatus | None = None
    next_update_at: StrictStr | None = None


class MarkReadRequest(WireModel):
    updated_at: StrictStr | None = None


class RemindRequest(WireModel):
    basis: StrictStr | None = None


class AnswerRequest(WireModel):
    choice: StrictStr


class IncidentUpdate(WireModel):
    id: str
    body: str
    status: IncidentStatus
    next_update_at: WireDateTime | None
    created_at: WireDateTime
    author: str


class Notice(WireModel):
    id: str
    title: str
    body: str
    choices: list[str]
    created_at: WireDateTime
    deadline: WireDateTime | None
    answer: str | None
    author: str
    kind: NoticeKind
    status: IncidentStatus | None
    impact: str | None
    workaround: str | None
    next_update_at: WireDateTime | None
    updated_at: WireDateTime
    updates: list[IncidentUpdate]
    read_at: WireDateTime | None
    recipient_count: int | None = None
    answered_count: int | None = None
    unanswered_count: int | None = None
    read_count: int | None = None
    unread_count: int | None = None


class NoticeList(WireModel):
    alerts: list[Notice]


class NoticePublication(WireModel):
    alert: Notice
    notification_status: NotificationStatus


class ReadReceipt(WireModel):
    read_at: WireDateTime | None


class NoticeRecipient(WireModel):
    user_id: str
    name: str
    answer: str | None
    answered_at: WireDateTime | None
    read_at: WireDateTime | None
    notification_status: NotificationStatus
    active: bool


class NoticeStatus(WireModel):
    alert: Notice
    recipients: list[NoticeRecipient]


class ReminderResult(WireModel):
    queued: int
    not_configured: int
    no_destination: int | None = None
    target_count: int
    notification_status: NotificationStatus


class AnswerResult(WireModel):
    answer: str
