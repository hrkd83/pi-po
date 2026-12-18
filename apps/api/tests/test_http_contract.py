import asyncio
import subprocess
import sys
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, Mock
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from starlette.routing import Mount

from pocket.main import app, employee_screen
from pocket.modules.identity import auth, scim
from pocket.platform.static import AppAssets


def test_openapi_documents_camel_case_contract():
    schema = app.openapi()
    assert schema["info"]["title"] == "pi-po API"
    routes = schema["paths"]
    components = schema["components"]["schemas"]
    assert "requestBody" in routes["/api/alerts"]["post"]
    assert "requestBody" in routes["/api/auth/passkey/verify"]["post"]
    assert "clientMessageId" in components["SendMessage"]["properties"]
    assert "requestId" in components["ApiError"]["properties"]
    assert "post" in routes["/api/demo/enrollment"]
    assert "userId" in components["DemoUserSelection"]["properties"]
    assert "patch" in routes["/scim/v2/Users/{user_id}"]


def test_validation_error_matches_request_header():
    # Validation runs before the route touches the DB.
    async def submit():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://localhost:3000") as client:
            return await client.post("/api/enrollment/options", json={"code": 42})

    response = asyncio.run(submit())
    error = response.json()
    assert response.status_code == 400
    assert error["code"] == "INVALID_REQUEST"
    assert error["requestId"] == response.headers["X-Request-ID"]


def test_employee_preview_does_not_catch_web_or_api_routes(tmp_path, monkeypatch):
    asset_dir = tmp_path / "_expo" / "static" / "js" / "web"
    asset_dir.mkdir(parents=True)
    (asset_dir / "app-test.js").write_text("console.log('pi-po Employee')", encoding="utf-8")
    (tmp_path / "index.html").write_text("<title>pi-po Employee</title>", encoding="utf-8")
    scim_settings = scim.settings.model_copy(update={"scim_token": SecretStr("fixture-token")})
    monkeypatch.setattr(scim, "settings", scim_settings)
    employee_mount = next(
        route for route in app.routes if isinstance(route, Mount) and route.name == "employee"
    )
    monkeypatch.setattr(employee_mount, "app", AppAssets(tmp_path, employee_screen, "missing"))

    async def check_routes():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://localhost:3000") as client:
            for route in ("/", "/groups", "/groups/test", "/notices/test", "/enroll"):
                response = await client.get(route)
                assert response.status_code == 200
                assert response.text == "<title>pi-po Employee</title>"
                assert response.headers["Cache-Control"] == "no-cache"
            asset = await client.get("/_expo/static/js/web/app-test.js")
            assert asset.status_code == 200
            assert asset.text == "console.log('pi-po Employee')"
            for route in (
                "/setup",
                "/setup/",
                "/setup/missing",
                "/admin",
                "/admin/",
                "/admin/alerts/test",
                "/admin/register",
                "/admin/register/",
                "/admin/?enroll=1",
                "/pocket-setup-assets/missing.js",
                "/pocket-web-assets/missing.js",
                "/api/missing",
                "/scim/v2/missing",
                "/groups/missing.js",
                "/notices/missing.js",
                "/enroll/test",
                "/Groups/test",
                "/groups%5Ctest",
                "/notices%5Ctest",
            ):
                response = await client.get(route, headers={"Authorization": "Bearer fixture-token"})
                assert response.status_code == 404, route

    asyncio.run(check_routes())


def test_employee_preview_can_be_disabled(tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("pi-po employee preview", encoding="utf-8")
    script = tmp_path / "_expo" / "static" / "js" / "web" / "entry.js"
    script.parent.mkdir(parents=True)
    script.write_text("console.log('pi-po')", encoding="utf-8")
    monkeypatch.setenv("POCKET_MOBILE_DIR", str(tmp_path))
    monkeypatch.setenv("POCKET_MOBILE_PREVIEW", "false")
    subprocess.run(
        [
            sys.executable,
            "-c",
            """
import asyncio
from httpx import ASGITransport, AsyncClient
from pocket.main import app

async def check():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://localhost") as client:
        for path in ("/", "/enroll", "/_expo/static/js/web/entry.js"):
            assert (await client.get(path)).status_code == 404, path
        assert (await client.get("/health/live")).status_code == 200

asyncio.run(check())
""",
        ],
        check=True,
    )


def test_demo_enrollment_issues_only_a_short_lived_registration_session(monkeypatch):
    user = {"id": "admin", "name": "Demo Admin", "role": "admin"}
    tickets = set()

    class EnrollmentDatabase:
        async def fetchval(self, query, user_id):
            assert "directory_active and not suspended" in query
            return user_id if user_id == user["id"] else None

        async def execute(self, query, digest, user_id, minutes):
            assert "insert into pocket_pc_tickets" in query
            assert user_id == user["id"]
            assert minutes == 15
            tickets.add(digest)

        async def fetchrow(self, query, digest):
            if "pocket_pc_tickets" in query and digest in tickets:
                return user
            return None

    database = EnrollmentDatabase()

    @asynccontextmanager
    async def use_database():
        yield database

    monkeypatch.setattr(auth, "transaction", use_database)
    monkeypatch.setattr(auth, "get_pool", lambda: database)
    settings = auth.settings.model_copy(update={"public_origin": "https://pocket.test", "demo_mode": True})
    monkeypatch.setattr(auth, "settings", settings)

    async def check_session():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="https://pocket.test") as client:
            assert (await client.post("/api/demo/enrollment", json={"userId": "employee"})).status_code == 404
            assert (await client.post("/api/demo/enrollment", json={"userId": "aoi"})).status_code == 403
            response = await client.post("/api/demo/enrollment", json={"userId": "admin", "client": "app"})
            assert response.status_code == 200
            assert response.json() == {"ok": True}
            cookies = response.headers.get_list("Set-Cookie")
            assert len(cookies) == 1
            assert cookies[0].startswith("pocket_pc=")
            assert set(cookies[0].split("; ")[1:]) == {
                "HttpOnly",
                "Max-Age=900",
                "Path=/",
                "SameSite=lax",
                "Secure",
            }
            session = (await client.get("/api/session")).json()
            assert session["user"] is None
            assert session["enrollmentUser"] == user
            assert (await client.get("/api/admin/users")).status_code == 401

            monkeypatch.setattr(auth, "settings", settings.model_copy(update={"demo_mode": False}))
            assert (await client.post("/api/demo/enrollment", json={"userId": "admin"})).status_code == 404
            assert len(tickets) == 1

    asyncio.run(check_session())


@pytest.mark.parametrize("use_federation", [False, True])
def test_entra_callback_redirects_to_setup_with_an_enrollment_ticket(monkeypatch, use_federation):
    tenant_id = "00000000-0000-0000-0000-000000000001"
    client_id = "00000000-0000-0000-0000-000000000002"
    employee_id = "00000000-0000-0000-0000-000000000003"
    state = "s" * 43
    origin = "https://pocket.test"
    identity_id = str(uuid4())
    identity = MagicMock()
    get_token = AsyncMock(return_value=Mock(token="fixture-assertion"))
    identity.return_value.__aenter__.return_value.get_token = get_token
    monkeypatch.setattr(auth, "ManagedIdentityCredential", identity)
    settings = auth.settings.model_copy(
        update={
            "demo_mode": False,
            "public_origin": origin,
            "entra_tenant_id": tenant_id,
            "entra_client_id": client_id,
            "entra_client_secret": None if use_federation else SecretStr("fixture"),
            "entra_client_pem_file": None,
            "entra_managed_identity_client_id": identity_id if use_federation else None,
            "entra_admin_object_ids": (employee_id,),
        }
    )
    monkeypatch.setattr(auth, "settings", settings)
    database = Mock(
        fetchrow=AsyncMock(return_value={"verifier": "test", "nonce": "test", "state": state}),
        fetchval=AsyncMock(return_value="employee"),
        execute=AsyncMock(),
    )

    @asynccontextmanager
    async def use_database():
        yield database

    monkeypatch.setattr(auth, "get_pool", lambda: database)
    monkeypatch.setattr(auth, "transaction", use_database)
    metadata = {"issuer": "fixture-issuer", "token_endpoint": "fixture-token", "jwks_uri": "fixture-keys"}
    monkeypatch.setattr(auth, "_discover", AsyncMock(return_value=metadata))
    identity_json = AsyncMock(side_effect=[{"id_token": "fixture"}, {"keys": []}])
    monkeypatch.setattr(auth, "_identity_json", identity_json)
    monkeypatch.setattr(auth, "_read_id_token", Mock(return_value={"tid": tenant_id, "oid": employee_id}))

    async def check_callback():
        async with AsyncClient(transport=ASGITransport(app=app), base_url=origin) as client:
            client.cookies.set("pocket_oidc", "t" * 43)
            response = await client.get(
                "/api/entra/callback", params={"code": "fixture-code", "state": state}
            )
            assert response.status_code == 302
            assert response.headers["Location"] == "/setup/"
            assert {cookie.split("=", 1)[0] for cookie in response.headers.get_list("Set-Cookie")} == {
                "pocket_oidc",
                "pocket_pc",
            }
            assert (await client.get("/api/admin/users")).status_code == 401

    asyncio.run(check_callback())
    exchange = identity_json.await_args_list[0].args[2]
    if use_federation:
        identity.assert_called_once_with(client_id=identity_id)
        get_token.assert_awaited_once_with("api://AzureADTokenExchange/.default")
        identity.return_value.__aexit__.assert_awaited_once()
        proof = {
            "client_assertion": "fixture-assertion",
            "client_assertion_type": "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
        }
    else:
        identity.assert_not_called()
        proof = {"client_secret": "fixture"}
    assert exchange == {
        "client_id": client_id,
        "code": "fixture-code",
        "redirect_uri": origin + "/api/entra/callback",
        "grant_type": "authorization_code",
        "code_verifier": "test",
        **proof,
    }
    ticket, role = database.execute.await_args_list
    assert "insert into pocket_pc_tickets" in ticket.args[0]
    assert role.args[1:] == ("employee", "admin")
