from typing import Literal

from pydantic import StrictFloat, StrictInt, StrictStr

from ...platform.schemas import WireDateTime, WireModel
from ..identity.schemas import Employee


class GroupName(WireModel):
    name: StrictStr


class GroupCreate(GroupName):
    member_ids: list[StrictStr] | None = None


class GroupMembers(WireModel):
    member_ids: list[StrictStr]


class SendMessage(WireModel):
    body: StrictStr
    client_message_id: StrictStr


class MarkMessageRead(WireModel):
    message_id: StrictStr | StrictInt | StrictFloat


class Message(WireModel):
    id: str
    body: str
    created_at: WireDateTime
    author_id: str
    author: str


class Group(WireModel):
    id: str
    name: str
    created_at: WireDateTime
    unread_count: int
    last_message: Message | None


class GroupList(WireModel):
    groups: list[Group]


class GroupResponse(WireModel):
    group: Group


class GroupMember(Employee):
    membership_role: Literal["admin", "member"]
    joined_at: WireDateTime


class GroupDetails(GroupResponse):
    can_manage: bool
    members: list[GroupMember]


class MessagePage(WireModel):
    messages: list[Message]
    next_before: str | None


class SendMessageResult(WireModel):
    message: Message
    notification_status: Literal["not_configured", "no_destination", "queued"] | None = None
