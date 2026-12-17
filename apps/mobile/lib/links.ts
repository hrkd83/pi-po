import type { Href } from "expo-router";

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const codePattern = /^[\w-]{43}$/;

export function extractEnrollmentCode(
  value: string,
  expectedOrigin = process.env.EXPO_PUBLIC_API_URL ?? "",
) {
  const input = value.trim();
  try {
    const url = new URL(input);
    if (
      (expectedOrigin && url.origin !== new URL(expectedOrigin).origin) ||
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password ||
      !["/", "/enroll"].includes(url.pathname)
    )
      return "";
    const code =
      new URLSearchParams(url.hash.slice(1)).get("code") ??
      url.searchParams.get("code");
    return code && codePattern.test(code) ? code : "";
  } catch {
    return codePattern.test(input) ? input : "";
  }
}

export function notificationDestination(
  data: Record<string, unknown>,
): Href | null {
  if (
    (data.kind === "alert" || data.kind === "alert_reminder") &&
    typeof data.alertId === "string" &&
    uuid.test(data.alertId)
  ) {
    return { pathname: "/notices/[id]", params: { id: data.alertId } };
  }
  if (
    data.kind === "chat" &&
    typeof data.groupId === "string" &&
    uuid.test(data.groupId)
  ) {
    return { pathname: "/groups/[id]", params: { id: data.groupId } };
  }
  if (data.kind === "test") return "/";
  return null;
}
