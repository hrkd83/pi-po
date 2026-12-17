import asyncio
import json
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import ValidationError

from pocket.main import app
from pocket.modules.identity import auth
from pocket.modules.notifications import api
from pocket.modules.notifications.apns import APNs, Delivery, classify
from pocket.modules.notifications.delivery import MAX_ATTEMPTS, next_status
from pocket.platform.config import Settings

DEVICE_PATH = "/api/notifications/device"


def test_registration_requires_a_valid_app_session_and_never_echoes_the_device_token(monkeypatch):
    async def verify():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="https://pocket.test"
        ) as client:
            device = {"platform": "ios", "token": "FA" * 32}
            client.cookies.set("pocket_session", "X" * 43)
            assert (await client.post(DEVICE_PATH, json=device)).status_code == 401
            assert (await client.delete(DEVICE_PATH)).status_code == 401
            client.headers["authorization"] = "Bearer " + "x" * 43
            monkeypatch.setattr(auth, "_active_identity", AsyncMock(return_value=None))
            assert (await client.post(DEVICE_PATH, json=device)).status_code == 401
            monkeypatch.setattr(
                auth,
                "_active_identity",
                AsyncMock(return_value=auth.ActiveIdentity({"id": "a"}, "a", "session")),
            )
            for invalid in ["abc", "ab" * 32 + "d", "ab" * 257, "ab" * 32 + "/path", "ExpoPushToken[ah]"]:
                response = await client.post(DEVICE_PATH, json={"platform": "ios", "token": invalid})
                assert response.status_code == 400
                assert invalid not in response.text
            monkeypatch.setattr(api, "settings", api.settings.model_copy(update={"apns_enabled": False}))
            response = await client.post(DEVICE_PATH, json=device)
            assert response.status_code == 200 and response.json() == {"ok": True, "configured": False}

    asyncio.run(verify())


def test_demo_cannot_send_push():
    with pytest.raises(ValidationError, match="DEMO_MODE=false"):
        Settings(demo_mode=True, apns_enabled=True, apns_bundle_id="org.example.pocket")


@pytest.mark.parametrize(
    "environment,server", [("sandbox", "api.sandbox.push.apple.com"), ("production", "api.push.apple.com")]
)
def test_apns_signs_and_reuses_token_and_only_sends_generic_text(environment, server, tmp_path):
    key = ec.generate_private_key(ec.SECP256R1())
    key_file = tmp_path / "test.p8"
    key_file.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
        )
    )
    config = Settings(
        demo_mode=False,
        apns_enabled=True,
        apns_environment=environment,
        apns_bundle_id="org.example.pocket",
        apns_key_id="APNSTEST01",
        apns_team_id="TESTTEAM01",
        apns_key_file=key_file,
    )
    requests: list[httpx.Request] = []

    def respond(request: httpx.Request):
        requests.append(request)
        if len(requests) == 3:
            raise httpx.ReadTimeout("test")
        return httpx.Response(200)

    async def verify():
        target = uuid4()
        delivery_id = uuid4()
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            provider = APNs(client, config)
            for kind in ["alert", "alert_reminder", "chat"]:
                delivery = await provider.send("ab" * 32, delivery_id, kind, target)
                assert delivery == (Delivery("TransportError", 5) if kind == "chat" else Delivery())
                request = requests[-1]
                assert request.method == "POST" and request.url == f"https://{server}/3/device/" + "ab" * 32
                assert request.headers["apns-topic"] == "org.example.pocket"
                assert request.headers["apns-push-type"] == "alert"
                assert request.headers["apns-id"] == request.headers["apns-collapse-id"] == str(delivery_id)
                payload = json.loads(request.content)
                assert set(payload) == {"aps", "body"}
                assert payload["body"] == {
                    "kind": kind,
                    "groupId" if kind == "chat" else "alertId": str(target),
                }
                assert payload["aps"]["alert"]["title"] == "pi-po"
                assert str(target) not in str(payload["aps"])
            headers = {request.headers["authorization"] for request in requests}
            assert len(headers) == 1
            token = headers.pop().removeprefix("bearer ")
            assert jwt.get_unverified_header(token)["kid"] == config.apns_key_id
            claims = jwt.decode(token, key.public_key(), algorithms=["ES256"], issuer=config.apns_team_id)
            assert set(claims) == {"iat", "iss"}

    asyncio.run(verify())


def test_retry_policy_limits_and_provider_errors():
    assert next_status(Delivery(), 1) == ("sent", 0)
    for code, reason in [(410, "Unregistered"), (400, "DeviceTokenNotForTopic"), (400, "BadDeviceToken")]:
        result = classify(httpx.Response(code, json={"reason": reason}))
        assert result.invalid_device and next_status(result, 1) == ("failed", 0)
    for code in (429, 500, 503):
        result = classify(httpx.Response(code, text="invalid response"))
        assert next_status(result, 1)[0] == "queued"
        assert next_status(result, 2)[1] > next_status(result, 1)[1]
        assert next_status(result, MAX_ATTEMPTS) == ("failed", 0)
    result = classify(httpx.Response(403, json={"reason": "sensitive response"}))
    assert result == Delivery("HTTP403") and next_status(result, 1) == ("failed", 0)
