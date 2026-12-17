import hashlib
import hmac
import json
import logging
import re
from collections.abc import Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any, NoReturn
from urllib.parse import quote
from uuid import uuid4

import asyncpg
from fastapi import APIRouter, Request
from fastapi.routing import APIRoute
from starlette.responses import Response

from ... import PRODUCT_NAME
from ...platform.config import settings
from ...platform.db import transaction
from ...platform.errors import json_response
from .repository import audit, revoke_user_access

CORE = "urn:ietf:params:scim:schemas:core:2.0:User"
ENTERPRISE = "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User"
PATCH = "urn:ietf:params:scim:api:messages:2.0:PatchOp"
ERROR = "urn:ietf:params:scim:api:messages:2.0:Error"
LIST = "urn:ietf:params:scim:api:messages:2.0:ListResponse"
SCIM_MEDIA_TYPE = "application/scim+json"
MAX_BODY_BYTES = 256 * 1024
MISSING = object()
GUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE)
USER_FILTER = re.compile(r'(userName|externalId|id)\s+eq\s+("(?:[^"\\]|\\.)*")', re.IGNORECASE)
ACTIVE_FILTER = re.compile(r"active\s+eq\s+(true|false)", re.IGNORECASE)
WORK_EMAIL_PATH = re.compile(r"""emails(?:\[type eq ["']work["']\])?\.value""")
logger = logging.getLogger(__name__)


class ScimError(Exception):
    def __init__(self, detail: str, scim_type: str | None = "invalidValue", status: int = 400):
        super().__init__(detail)
        self.scim_type = scim_type
        self.status = status


def fail(detail: str, scim_type: str | None = "invalidValue", status: int = 400) -> NoReturn:
    raise ScimError(detail, scim_type, status)


def response(value: Any, status_code: int = 200) -> Response:
    return json_response(value, status_code=status_code, media_type=SCIM_MEDIA_TYPE)


def error_response(error: ScimError) -> Response:
    body = {"schemas": [ERROR], "status": str(error.status), "detail": str(error)}
    if error.scim_type:
        body["scimType"] = error.scim_type
    result = response(body, error.status)
    if error.status == 401:
        result.headers["WWW-Authenticate"] = "Bearer"
    return result


class ScimRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request: Request) -> Response:
            try:
                authenticate(request)
                result = await handler(request)
            except ScimError as error:
                result = error_response(error)
            except asyncpg.UniqueViolationError:
                result = error_response(
                    ScimError("A user with this identifier already exists.", "uniqueness", 409)
                )
            except Exception as error:  # noqa: BLE001 - Return a SCIM envelope without internal error details.
                logger.error("SCIM request failed (%s)", type(error).__name__)
                result = error_response(ScimError("SCIM request could not be completed.", None, 500))
            result.headers["Cache-Control"] = "no-store"
            return result

        return handle


router = APIRouter(route_class=ScimRoute)


def authenticate(request: Request) -> None:
    token = settings.scim_token.get_secret_value() if settings.scim_token is not None else None
    if not token:
        fail("SCIM is not configured.", None, 503)
    authorization = re.fullmatch(r"Bearer\s+(\S+)", request.headers.get("authorization", ""), re.IGNORECASE)
    supplied = authorization[1] if authorization else ""
    valid = hmac.compare_digest(
        hashlib.sha256(token.encode()).digest(), hashlib.sha256(supplied.encode()).digest()
    )
    if authorization is None or not valid:
        fail("A valid provisioning token is required.", None, 401)


async def request_object(request: Request) -> dict:
    media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if media_type not in {"application/json", SCIM_MEDIA_TYPE}:
        fail("A resource object is required.", "invalidSyntax")
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_BODY_BYTES:
            fail("Request body is too large.", None, 413)
        raw.extend(chunk)
    try:
        value = json.loads(raw)
    except (ValueError, UnicodeError, RecursionError):
        fail("JSONの形式が正しくありません。", "invalidSyntax")
    return resource_object(value)


def resource_object(value: Any) -> dict:
    if not isinstance(value, dict):
        fail("A resource object is required.", "invalidSyntax")
    return value


def field(value: Mapping, name: str, default=MISSING) -> Any:
    key = name.lower()
    matches = [item for attribute, item in value.items() if attribute.lower() == key]
    if len(matches) > 1:
        fail(f"Duplicate attribute: {name}", "invalidSyntax")
    return matches[0] if matches else default


def string(value: Any, name: str, limit: int = 255) -> str:
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > limit:
        fail(f"Invalid {name}.")
    return value.strip()


def parse_active(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    # Microsoft's classic provisioning client may send string Booleans.
    if isinstance(value, str) and value.lower() in {"true", "false"}:
        return value.lower() == "true"
    fail("active must be a Boolean.")


def directory_subject(value: Any) -> str:
    subject = string(value, "externalId")
    return subject.lower() if GUID.fullmatch(subject) else subject


def require_schema(body: Mapping, required: str) -> None:
    schemas = field(body, "schemas")
    if not isinstance(schemas, list) or required not in schemas:
        fail(f"Missing schema {required}.", "invalidSyntax")


def user_resource(row: Mapping) -> dict:
    result = {
        "schemas": [CORE, ENTERPRISE],
        "id": row["id"],
        "userName": row["scim_user_name"] or row["email"],
        "displayName": row["name"],
        "name": {"givenName": row["given_name"], "familyName": row["family_name"]},
        "active": row["directory_active"],
        "emails": [{"value": row["email"], "type": "work", "primary": True}],
        "title": row["job_title"],
        ENTERPRISE: {"department": row["department"]},
        "meta": {
            "resourceType": "User",
            "created": row["created_at"],
            "lastModified": row["updated_at"],
            "location": f"{settings.public_origin}/scim/v2/Users/{quote(row['id'], safe='')}",
        },
    }
    if row["external_id"]:
        result["externalId"] = row["external_id"]
    return result


@dataclass(frozen=True)
class Profile:
    name: str
    email: str
    external_id: str | None
    directory_active: bool
    department: str
    job_title: str
    given_name: str
    family_name: str
    scim_user_name: str

    def columns(self) -> tuple:
        return (
            self.name,
            self.email,
            self.external_id,
            self.directory_active,
            self.department,
            self.job_title,
            self.given_name,
            self.family_name,
            self.scim_user_name,
        )


def profile(data: Mapping, previous: Mapping | None = None) -> Profile:
    previous = previous or {}
    user_name = field(data, "userName", None)
    user_name = string(previous.get("scim_user_name") if user_name is None else user_name, "userName")
    external_value = field(data, "externalId")
    external_id = (
        previous.get("external_id") if external_value is MISSING else directory_subject(external_value)
    )
    if previous.get("external_id") and external_id != previous["external_id"]:
        fail("externalId cannot be reassigned.", "mutability")

    names = field(data, "name")
    if names is MISSING:
        given, family = previous.get("given_name", ""), previous.get("family_name", "")
    else:
        names = resource_object(names)
        given = field(names, "givenName", None)
        family = field(names, "familyName", None)
        given, family = "" if given is None else given, "" if family is None else family
    if not isinstance(given, str) or not isinstance(family, str) or len(given) > 120 or len(family) > 120:
        fail("Invalid name.")
    fallback_name = " ".join(part for part in (given, family) if part) or user_name
    display_name = field(data, "displayName", None)
    if display_name is None:
        display_name = previous.get("name", fallback_name)
    name = string(display_name, "displayName", 120)

    emails = field(data, "emails")
    email = previous.get("email", user_name)
    if emails is not MISSING:
        if not isinstance(emails, list) or len(emails) > 20:
            fail("Invalid emails.")
        entries = [resource_object(entry) for entry in emails]
        if entries:
            selected = next((entry for entry in entries if field(entry, "primary") is True), None)
            if selected is None:
                selected = next(
                    (entry for entry in entries if str(field(entry, "type")).lower() == "work"), entries[0]
                )
            email = field(selected, "value")
        else:
            email = user_name
    email = string(email, "emails.value", 254)
    if not re.fullmatch(r"[^\s@]+@[^\s@]+", email):
        fail("A work email or email-form userName is required.")

    enterprise = field(data, ENTERPRISE)
    department = (
        previous.get("department", "")
        if enterprise is MISSING
        else field(resource_object(enterprise), "department", "")
    )
    title = field(data, "title", None)
    title = previous.get("job_title", "") if title is None else title
    department = "" if department is None else department
    if (
        not isinstance(department, str)
        or not isinstance(title, str)
        or len(department) > 200
        or len(title) > 200
    ):
        fail("Invalid department or title.")
    active_value = field(data, "active")
    active = previous.get("directory_active", True) if active_value is MISSING else parse_active(active_value)
    return Profile(name, email, external_id, active, department, title, given, family, user_name)


@asynccontextmanager
async def directory_transaction(*, write: bool = False):
    tenant = settings.entra_tenant_id
    if not tenant:
        fail("SCIM tenant is not configured.", status=503)
    async with transaction() as conn:
        # Shares the directory lock with business operations and manual suspension.
        if write:
            await conn.execute("select pg_advisory_xact_lock(184803, 1)")
        else:
            await conn.execute("select pg_advisory_xact_lock_shared(184803, 1)")
        yield conn, tenant


async def find_user(conn: asyncpg.Connection, user_id: str, tenant: str, *, lock: bool = False):
    sql = """select * from users where id = $1 and tenant_id = $2
        and scim_user_name is not null and scim_deleted_at is null"""
    row = await conn.fetchrow(sql + (" for update" if lock else ""), user_id, tenant)
    if row is None:
        fail("User not found.", status=404)
    return row


async def save_profile(conn: asyncpg.Connection, user_id: str, tenant: str, item: Profile):
    row = await conn.fetchrow(
        """update users set name = $3, email = $4,
        external_id = $5, directory_active = $6, department = $7, job_title = $8,
        given_name = $9, family_name = $10, scim_user_name = $11,
        scim_deleted_at = null, updated_at = clock_timestamp()
        where id = $1 and tenant_id = $2 returning *""",
        user_id,
        tenant,
        *item.columns(),
    )
    if row is None:
        fail("User not found.", status=404)
    if not item.directory_active:
        await revoke_user_access(conn, user_id, revoke_passkeys=True)
    return row


def attribute(name: str, field_type: str = "string", *, required=False, multiple=False, **extra) -> dict:
    return {
        "name": name,
        "type": field_type,
        "multiValued": multiple,
        "required": required,
        "mutability": "readWrite",
        "returned": "default",
        **extra,
    }


USER_SCHEMA = {
    "id": CORE,
    "name": "User",
    "description": f"{PRODUCT_NAME} employee provisioned from Entra ID",
    "attributes": [
        attribute("userName", required=True, caseExact=False, uniqueness="server"),
        attribute("externalId", caseExact=True, uniqueness="server"),
        attribute("active", "boolean"),
        attribute("displayName"),
        attribute("name", "complex", subAttributes=[attribute("givenName"), attribute("familyName")]),
        attribute(
            "emails",
            "complex",
            multiple=True,
            subAttributes=[
                attribute("value", required=True),
                attribute("type"),
                attribute("primary", "boolean"),
            ],
        ),
        attribute("title"),
    ],
}
ENTERPRISE_SCHEMA = {
    "id": ENTERPRISE,
    "name": "EnterpriseUser",
    "description": f"{PRODUCT_NAME} employee department",
    "attributes": [attribute("department")],
}
RESOURCE_TYPE = {
    "schemas": ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"],
    "id": "User",
    "name": "User",
    "endpoint": "/Users",
    "schema": CORE,
    "schemaExtensions": [{"schema": ENTERPRISE, "required": False}],
}


def list_response(items: list, *, total: int | None = None, start: int = 1) -> Response:
    return response(
        {
            "schemas": [LIST],
            "totalResults": len(items) if total is None else total,
            "startIndex": start,
            "itemsPerPage": len(items),
            "Resources": items,
        }
    )


@router.get("/ServiceProviderConfig")
async def service_provider_config():
    return response(
        {
            "schemas": ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
            "patch": {"supported": True},
            "bulk": {"supported": False, "maxOperations": 0, "maxPayloadSize": 0},
            "filter": {"supported": True, "maxResults": 200},
            "changePassword": {"supported": False},
            "sort": {"supported": False},
            "etag": {"supported": False},
            "authenticationSchemes": [
                {
                    "type": "oauthbearertoken",
                    "name": "Bearer token",
                    "description": "Provisioning-only bearer credential",
                    "primary": True,
                }
            ],
        }
    )


@router.get("/Schemas")
async def list_schemas():
    return list_response([USER_SCHEMA, ENTERPRISE_SCHEMA])


@router.get("/Schemas/{schema_id}")
async def get_schema(schema_id: str):
    schemas = {CORE: USER_SCHEMA, ENTERPRISE: ENTERPRISE_SCHEMA}
    if schema_id not in schemas:
        fail("Schema not found.", None, 404)
    return response(schemas[schema_id])


@router.get("/ResourceTypes")
async def list_resource_types():
    return list_response([RESOURCE_TYPE])


@router.get("/ResourceTypes/User")
async def get_resource_type():
    return response(RESOURCE_TYPE)


def pagination(request: Request, name: str, default: str, minimum: int, maximum: int) -> int:
    values = request.query_params.getlist(name)
    value = values[0] if values else default
    digits = value.lstrip("0") or "0"
    if len(values) > 1 or not re.fullmatch(r"[0-9]+", value) or len(digits) > 16:
        fail("Invalid pagination.")
    result = int(digits)
    if not minimum <= result <= maximum:
        fail("Invalid pagination.")
    return result


def user_filter(request: Request) -> tuple[str, tuple]:
    values = request.query_params.getlist("filter")
    if not values:
        return "", ()
    if len(values) != 1 or len(values[0]) > 1000:
        fail("Unsupported filter.", "invalidFilter")
    string_match = USER_FILTER.fullmatch(values[0])
    if string_match:
        try:
            value = json.loads(string_match[2])
        except ValueError:
            fail("Invalid filter.", "invalidFilter")
        field_name = string_match[1].lower()
        if field_name == "username":
            return " and lower(scim_user_name) = lower($2)", (value,)
        if field_name == "externalid":
            return " and external_id = $2", (directory_subject(value),)
        return " and id = $2", (value,)
    boolean_match = ACTIVE_FILTER.fullmatch(values[0])
    if boolean_match:
        return " and directory_active = $2", (boolean_match[1].lower() == "true",)
    fail("Only userName, externalId, id, or active equality filters are supported.", "invalidFilter")


@router.get("/Users")
async def list_users(request: Request):
    async with directory_transaction() as (conn, tenant):
        start = pagination(request, "startIndex", "1", 1, 2**53 - 1)
        count = pagination(request, "count", "100", 0, 200)
        condition, params = user_filter(request)
        args = (tenant, *params)
        where = "where tenant_id = $1 and scim_user_name is not null and scim_deleted_at is null" + condition
        total = await conn.fetchval(f"select count(*) from users {where}", *args)
        rows = await conn.fetch(
            f"select * from users {where} order by id offset ${len(args) + 1} limit ${len(args) + 2}",
            *args,
            start - 1,
            count,
        )
    return list_response([user_resource(row) for row in rows], total=total, start=start)


@router.get("/Users/{user_id}")
async def get_user(user_id: str):
    async with directory_transaction() as (conn, tenant):
        row = await find_user(conn, user_id, tenant)
    return response(user_resource(row))


async def insert_profile(conn: asyncpg.Connection, user_id: str, tenant: str, item: Profile):
    return await conn.fetchrow(
        """insert into users (id, tenant_id, name, email, external_id,
        directory_active, department, job_title, given_name, family_name, scim_user_name)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning *""",
        user_id,
        tenant,
        *item.columns(),
    )


@router.post("/Users")
async def create_user(request: Request):
    body = await request_object(request)
    require_schema(body, CORE)
    item = profile(body)
    async with directory_transaction(write=True) as (conn, tenant):
        previous = None
        if item.external_id:
            previous = await conn.fetchrow(
                "select * from users where tenant_id = $1 and external_id = $2 for update",
                tenant,
                item.external_id,
            )
            if (
                previous
                and previous["scim_user_name"]
                and previous["directory_active"]
                and not previous["scim_deleted_at"]
            ):
                fail("externalId already exists.", "uniqueness", 409)
        if previous:
            row = await save_profile(conn, previous["id"], tenant, item)
        else:
            row = await insert_profile(conn, f"scim-{uuid4()}", tenant, item)
        if row is None:
            raise RuntimeError("SCIM profile upsert did not return a row")
        await audit(
            conn,
            None,
            "scim.user.create",
            "user",
            row["id"],
            {"tenantId": tenant, "directoryActive": item.directory_active},
        )
    output = user_resource(row)
    result = response(output, 201)
    result.headers["Location"] = output["meta"]["location"]
    return result


@router.put("/Users/{user_id}")
async def replace_user(user_id: str, request: Request):
    body = await request_object(request)
    require_schema(body, CORE)
    async with directory_transaction(write=True) as (conn, tenant):
        previous = await find_user(conn, user_id, tenant, lock=True)
        # Full replacement resets omitted writable profile attributes.
        item = profile(body, {"external_id": previous["external_id"]})
        row = await save_profile(conn, user_id, tenant, item)
        await audit(
            conn,
            None,
            "scim.user.replace",
            "user",
            user_id,
            {"tenantId": tenant, "directoryActive": item.directory_active},
        )
    return response(user_resource(row))


def patch_fields(op: Mapping, current: Profile) -> Mapping:
    verb = str(field(op, "op")).lower()
    if verb not in {"add", "replace", "remove"}:
        fail("Unsupported PATCH operation.", "invalidSyntax")
    path_value, value = field(op, "path"), field(op, "value")
    if path_value is MISSING:
        if verb == "remove":
            fail("A remove path is required.", "noTarget")
        return resource_object(value)
    if not isinstance(path_value, str):
        fail("Invalid path.", "invalidPath")
    path = path_value.lower().removeprefix(CORE.lower() + ":")
    remove = verb == "remove"
    if path == "active":
        return {"active": True if remove else parse_active(value)}
    if path in {"username", "displayname", "externalid"}:
        if remove:
            fail(f"{path_value} cannot be removed.", "mutability")
        return {path: value}
    if path == "title":
        return {"title": "" if remove else value}
    if path == "name":
        return {"name": {} if remove else value}
    if path in {"name.givenname", "name.familyname"}:
        names = {"givenName": current.given_name, "familyName": current.family_name}
        names["givenName" if path == "name.givenname" else "familyName"] = "" if remove else value
        return {"name": names}
    if path == "emails":
        return {"emails": [] if remove else value}
    if WORK_EMAIL_PATH.fullmatch(path):
        return {"emails": [] if remove else [{"type": "work", "primary": True, "value": value}]}
    if path == ENTERPRISE.lower():
        return {ENTERPRISE: {} if remove else value}
    if path in {ENTERPRISE.lower() + ":department", "department"}:
        return {ENTERPRISE: {"department": "" if remove else value}}
    fail("Unsupported PATCH path.", "invalidPath")


@router.patch("/Users/{user_id}")
async def patch_user(user_id: str, request: Request):
    body = await request_object(request)
    require_schema(body, PATCH)
    operations = field(body, "Operations")
    if not isinstance(operations, list) or not 1 <= len(operations) <= 100:
        fail("Operations must contain 1–100 changes.", "invalidSyntax")
    async with directory_transaction(write=True) as (conn, tenant):
        previous = await find_user(conn, user_id, tenant, lock=True)
        item = profile({}, previous)
        for operation in operations:
            item = profile(patch_fields(resource_object(operation), item), vars(item))
        row = await save_profile(conn, user_id, tenant, item)
        await audit(
            conn,
            None,
            "scim.user.patch",
            "user",
            user_id,
            {"tenantId": tenant, "directoryActive": item.directory_active},
        )
    return response(user_resource(row))


@router.delete("/Users/{user_id}")
async def delete_user(user_id: str):
    async with directory_transaction(write=True) as (conn, tenant):
        await find_user(conn, user_id, tenant, lock=True)
        await conn.execute(
            """update users set directory_active = false, scim_deleted_at = clock_timestamp(),
            updated_at = clock_timestamp() where id = $1""",
            user_id,
        )
        await revoke_user_access(conn, user_id, revoke_passkeys=True)
        await audit(conn, None, "scim.user.delete", "user", user_id, {"tenantId": tenant})
    return Response(status_code=204, media_type=SCIM_MEDIA_TYPE)


@router.api_route(
    "", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"], include_in_schema=False
)
@router.api_route(
    "/{path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
    include_in_schema=False,
)
async def unsupported_route():
    fail("Only the configured User provisioning endpoints are supported.", None, 404)
