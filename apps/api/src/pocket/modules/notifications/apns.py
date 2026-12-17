"""Direct APNs transport. Only this process needs the mounted provider key."""

import asyncio
import time
from dataclasses import dataclass
from uuid import UUID

import httpx
import jwt

from ... import PRODUCT_NAME
from ...platform.config import Settings


@dataclass(frozen=True)
class Delivery:
    reason: str | None = None
    retry_after: int | None = None
    invalid_device: bool = False


def notification_payload(kind: str, target: UUID) -> dict:
    # expo-notifications exposes the APNs custom 'body' object as content.data.
    # Do not put staff, group, incident or message text in the lock-screen payload.
    message = {
        "alert": "ITからのお知らせが届きました。",
        "alert_reminder": "未読のお知らせがあります。",
        "chat": "新しいメッセージがあります。",
    }[kind]
    key = "groupId" if kind == "chat" else "alertId"
    return {
        "aps": {"alert": {"title": PRODUCT_NAME, "body": message}, "sound": "default"},
        "body": {"kind": kind, key: str(target)},
    }


def classify(response: httpx.Response) -> Delivery:
    status = response.status_code
    if status == 200:
        return Delivery()
    try:
        data = response.json()
    except ValueError:
        data = {}
    reason = data.get("reason") if isinstance(data, dict) else None
    # Persist only known reason codes. Never log the URL, body or raw HTTP exceptions.
    code = f"HTTP{status}"
    if status == 410 or (status == 400 and reason in ("BadDeviceToken", "DeviceTokenNotForTopic")):
        return Delivery(code if status == 410 else reason, invalid_device=True)
    if status == 403 and reason == "ExpiredProviderToken":
        return Delivery("ExpiredProviderToken", retry_after=5)
    if status == 429:
        if reason == "TooManyProviderTokenUpdates":
            return Delivery("TooManyProviderTokenUpdates", retry_after=1200)
        return Delivery(code, retry_after=30)
    if status >= 500:
        # Apple recommends waiting at least 15 minutes after a 5xx response.
        return Delivery(code, retry_after=900)
    return Delivery(code)


class APNs:
    def __init__(self, client: httpx.AsyncClient, config: Settings) -> None:
        if not (config.apns_enabled and config.apns_key_file and config.apns_team_id and config.apns_key_id):
            raise ValueError("APNs worker requires APNS_KEY_FILE, APNS_TEAM_ID and APNS_KEY_ID")
        self._client = client
        self._provider_key = config.apns_key_file.read_bytes()
        self._team = config.apns_team_id
        self._key_id = config.apns_key_id
        self._topic = config.apns_bundle_id
        self._host = (
            "api.sandbox.push.apple.com" if config.apns_environment == "sandbox" else "api.push.apple.com"
        )
        self._issued = 0
        self._jwt = ""
        self._authorization()  # Validate the signing key before claiming any deliveries.

    def _authorization(self) -> str:
        now = int(time.time())
        if not self._jwt or now - self._issued >= 50 * 60:
            self._jwt = jwt.encode(
                {"iss": self._team, "iat": now},
                self._provider_key,
                algorithm="ES256",
                headers={"kid": self._key_id},
            )
            self._issued = now
        return f"bearer {self._jwt}"

    async def send(self, token: str, delivery_id: UUID, kind: str, target: UUID) -> Delivery:
        headers = {
            "authorization": self._authorization(),
            "apns-topic": self._topic,
            "apns-id": str(delivery_id),
            "apns-collapse-id": str(delivery_id),
            "apns-priority": "10",
            "apns-push-type": "alert",
            "apns-expiration": str(int(time.time()) + 3600),
        }
        try:
            async with asyncio.timeout(10):
                response = await self._client.post(
                    f"https://{self._host}/3/device/{token}",
                    headers=headers,
                    json=notification_payload(kind, target),
                )
        except (httpx.TransportError, TimeoutError):
            return Delivery("TransportError", retry_after=5)
        delivery = classify(response)
        if delivery.reason == "ExpiredProviderToken":
            self._jwt = ""
        return delivery
