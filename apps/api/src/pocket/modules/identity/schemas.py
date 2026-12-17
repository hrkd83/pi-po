from typing import Any, Literal

from pydantic import Field, StrictBool, StrictStr

from ...platform.schemas import WireDateTime, WireModel


class AuthUser(WireModel):
    id: str
    name: str
    role: Literal["admin", "employee"]


class Employee(AuthUser):
    email: str
    department: str
    title: str
    directory_active: bool
    suspended: bool
    active: bool


class EmployeeList(WireModel):
    users: list[Employee]
    active_count: int | None = None


class EmployeeResponse(WireModel):
    user: Employee


class SuspensionRequest(WireModel):
    suspended: StrictBool


class SessionState(WireModel):
    user: AuthUser | None
    demo_mode: bool
    entra_enabled: bool
    enrollment_user: AuthUser | None


class DemoUsers(WireModel):
    users: list[AuthUser]


class SessionStart(WireModel):
    user: AuthUser
    token: str | None = None


class DemoUserSelection(WireModel):
    user_id: StrictStr = Field(min_length=1, max_length=256)


class DemoLogin(DemoUserSelection):
    client: StrictStr | None = None


class EnrollmentCode(WireModel):
    code: StrictStr = Field(min_length=1, max_length=256)


class EnrollmentConfirm(EnrollmentCode):
    confirmation_code: StrictStr = Field(min_length=1, max_length=256)


class EnrollmentStart(WireModel):
    code: str
    confirmation_code: str
    expires_at: WireDateTime
    enrollment_url: str
    qr_data_url: str


class EnrollmentStatus(WireModel):
    status: Literal["pending", "started", "ready", "confirmed"]
    expires_at: WireDateTime


class PasskeyResponse(WireModel):
    transaction_id: StrictStr = Field(min_length=1, max_length=256)
    response: dict[str, Any]
    client: StrictStr | None = None


class PasskeyOptions(WireModel):
    options: dict[str, Any]
    transaction_id: str


class EnrollmentOptions(PasskeyOptions):
    confirmation_code: str


class EnrollmentRegistered(WireModel):
    confirmation_code: str
