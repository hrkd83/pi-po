import re
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from .errors import HttpError

UUID_PATTERN = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE)


MESSAGE_ID_PATTERN = re.compile(r"[1-9][0-9]{0,18}")


MAX_MESSAGE_ID = 9223372036854775807


def text(value: Any, label: str, maximum: int) -> str:
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > maximum:
        raise HttpError(400, f"{label}を1〜{maximum}文字で入力してください。")
    return value.strip()


def resource_id(value: str) -> UUID:
    if not UUID_PATTERN.fullmatch(value):
        raise HttpError(400, "識別子の形式が正しくありません。")
    return UUID(value)


def member_ids(value: Any) -> list[str]:
    if (
        not isinstance(value, list)
        or len(value) > 1000
        or any(not isinstance(item, str) or not 1 <= len(item) <= 200 for item in value)
    ):
        raise HttpError(400, "参加者の指定が正しくありません。")
    return sorted(set(value))


def message_cursor(value: Any) -> int | None:
    if value is None:
        return None
    if not isinstance(value, str) or not MESSAGE_ID_PATTERN.fullmatch(value) or int(value) > MAX_MESSAGE_ID:
        raise HttpError(400, "メッセージの位置が正しくありません。")
    return int(value)


def option(value: Any, choices: tuple[str, ...], label: str) -> str:
    if value not in choices:
        raise HttpError(400, f"{label}の指定が正しくありません。")
    return value


def optional_text(value: Any, label: str, maximum: int) -> str | None:
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    return text(value, label, maximum)


def parse_date(value: Any, invalid_message: str) -> datetime:
    if not isinstance(value, str):
        raise HttpError(400, invalid_message)
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError as error:
        raise HttpError(400, invalid_message) from error
    return parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed.astimezone(UTC)


def optional_future_date(value: Any, label: str) -> datetime | None:
    if value is None or value == "":
        return None
    date = parse_date(value, f"{label}が正しくありません。")
    if date <= datetime.now(UTC):
        raise HttpError(400, f"{label}は未来の日時にしてください。")
    return date
