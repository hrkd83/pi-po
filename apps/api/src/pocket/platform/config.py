import re
from pathlib import Path
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

SOURCE_PROJECT = Path(__file__).resolve().parents[3]
BACKEND_DIR = SOURCE_PROJECT if (SOURCE_PROJECT / "sql").is_dir() else Path.cwd()
GUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE)
CsvList = Annotated[tuple[str, ...], NoDecode]


def http_origin(value: str) -> tuple[str, str]:
    url = urlsplit(value)
    if (
        url.scheme not in {"http", "https"}
        or not url.hostname
        or url.username is not None
        or url.path not in {"", "/"}
        or url.query
        or url.fragment
    ):
        raise ValueError("PUBLIC_ORIGIN must be an http(s) origin without a path")
    hostname = url.hostname.encode("idna").decode("ascii")
    host = f"[{hostname}]" if ":" in hostname else hostname
    default_port = 443 if url.scheme == "https" else 80
    if url.port is not None and url.port != default_port:
        host = f"{host}:{url.port}"
    return f"{url.scheme}://{host}", hostname


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_ignore_empty=True,
        extra="ignore",
        frozen=True,
        hide_input_in_errors=True,
        populate_by_name=True,
    )

    public_origin: str = "http://localhost:3000"
    webauthn_rp_id: str | None = None
    webauthn_origins: CsvList = ()
    demo_mode: bool = False
    database_url: SecretStr = SecretStr("postgresql://pocket:pocket@127.0.0.1:5432/pocket")
    pg_pool_max: int = Field(default=10, ge=1, le=40)
    port: int = Field(default=3000, ge=1, le=65535)
    log_level: str = "INFO"
    entra_tenant_id: str | None = None
    entra_client_id: str | None = None
    entra_client_secret: SecretStr | None = None
    entra_client_pem_file: Path | None = None
    entra_managed_identity_client_id: str | None = None
    entra_admin_object_ids: CsvList = ()
    scim_token: SecretStr | None = None
    ios_app_ids: CsvList = ()
    apns_enabled: bool = False
    apns_environment: Literal["sandbox", "production"] = "sandbox"
    apns_bundle_id: str = Field(default="", pattern=r"^[a-zA-Z0-9.-]*$", max_length=255)
    # Only the worker needs the provider's signing material.
    apns_team_id: str | None = Field(default=None, pattern="^[A-Z0-9]{10}$")
    apns_key_id: str | None = Field(default=None, pattern="^[A-Z0-9]{10}$")
    apns_key_file: Path | None = None
    android_app_package: str | None = None
    android_fingerprints: CsvList = Field(default=(), validation_alias="ANDROID_SHA256_FINGERPRINTS")
    mobile_preview: bool = Field(default=True, validation_alias="POCKET_MOBILE_PREVIEW")
    mobile_directory: Path = Field(default=BACKEND_DIR / "mobile", validation_alias="POCKET_MOBILE_DIR")

    @field_validator(
        "webauthn_origins", "entra_admin_object_ids", "ios_app_ids", "android_fingerprints", mode="before"
    )
    @classmethod
    def parse_csv(cls, value: Any) -> Any:
        if isinstance(value, str):
            return tuple(part.strip() for part in value.split(",") if part.strip())
        return value

    @field_validator("entra_tenant_id", "entra_client_id", "entra_managed_identity_client_id")
    @classmethod
    def validate_guid(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        value = value.strip().lower()
        if not GUID.fullmatch(value):
            raise ValueError("must be a GUID")
        return value

    @field_validator("entra_admin_object_ids")
    @classmethod
    def validate_admin_ids(cls, values: tuple[str, ...]) -> tuple[str, ...]:
        if any(not GUID.fullmatch(value) for value in values):
            raise ValueError("must contain only Entra object GUIDs")
        return tuple(value.lower() for value in values)

    @field_validator("public_origin")
    @classmethod
    def normalize_origin(cls, value: str) -> str:
        return http_origin(value)[0]

    @field_validator("log_level")
    @classmethod
    def normalize_log_level(cls, value: str) -> str:
        value = value.upper()
        if value not in {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}:
            raise ValueError("must be a standard Python logging level")
        return value

    @model_validator(mode="after")
    def validate_entra(self) -> "Settings":
        if self._entra_credential_count > 1:
            raise ValueError("Select just one Entra client credential")
        if self.entra_managed_identity_client_id and self.entra_managed_identity_client_id == self.entra_client_id:
            raise ValueError("The managed identity and Entra app must have different client IDs")
        if (self.entra_client_id or self._entra_credential_count) and not self.entra_enabled:
            raise ValueError("Entra login requires a tenant, client ID and client credential")
        if self.entra_enabled and self.demo_mode:
            raise ValueError("Set DEMO_MODE=false before enabling Entra login")
        if self.apns_enabled and (self.demo_mode or not self.apns_bundle_id):
            raise ValueError("APNs requires DEMO_MODE=false and APNS_BUNDLE_ID")
        return self

    @property
    def _entra_credential_count(self) -> int:
        return sum(
            bool(value)
            for value in (self.entra_client_secret, self.entra_client_pem_file, self.entra_managed_identity_client_id)
        )

    @property
    def entra_enabled(self) -> bool:
        return bool(self.entra_tenant_id and self.entra_client_id and self._entra_credential_count == 1)

    @property
    def rp_id(self) -> str:
        return self.webauthn_rp_id or http_origin(self.public_origin)[1]

    @property
    def expected_origins(self) -> tuple[str, ...]:
        return tuple(dict.fromkeys((self.public_origin, *self.webauthn_origins)))

    @property
    def cookie_secure(self) -> bool:
        return self.public_origin.startswith("https://")


settings = Settings()
