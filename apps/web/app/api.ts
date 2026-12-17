import { createPocketApi, type components } from "@pocket/api-client";
import { queryOptions } from "@tanstack/react-query";

export const api = createPocketApi({ credentials: "same-origin" }).schema;

type Models = components["schemas"];
export type Notice = Models["Notice"];
export type NoticeKind = Notice["kind"];
export type IncidentStatus = NonNullable<Notice["status"]>;
export type Session = Pick<Models["SessionState"], "user" | "demoMode">;
export type User = Models["Employee"];
export type Recipient = Models["NoticeRecipient"];
export type NoticeStatus = Models["NoticeStatus"];
export type NoticePublication = Models["PublishRequest"];
export type IncidentUpdate = Models["IncidentUpdateRequest"];

export const noticeKinds = [
  "update",
  "incident",
  "feature",
] as const satisfies readonly NoticeKind[];
export const incidentStatuses = [
  "investigating",
  "identified",
  "monitoring",
  "resolved",
] as const satisfies readonly IncidentStatus[];

export function responseData<T>({ data }: { data?: T }): T {
  if (data === undefined)
    throw new Error("pi-poから応答データを取得できませんでした。");
  return data;
}

export async function fetchSession(signal?: AbortSignal): Promise<Session> {
  const { user, demoMode } = responseData(
    await api.GET("/api/session", { signal }),
  );
  return { user, demoMode };
}

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: ({ signal }) => fetchSession(signal),
});

export const demoUsersQuery = queryOptions({
  queryKey: ["demo", "users"],
  queryFn: async ({ signal }) =>
    responseData(await api.GET("/api/demo/users", { signal })),
});

export const usersQuery = queryOptions({
  queryKey: ["admin", "users"],
  queryFn: async ({ signal }) =>
    responseData(await api.GET("/api/admin/users", { signal })),
  select: ({ users }) => users,
});

export const audienceQuery = queryOptions({
  ...usersQuery,
  select: ({ users, activeCount }: Models["EmployeeList"]) =>
    activeCount ?? users.filter(isActive).length,
});

export const noticesQuery = queryOptions({
  queryKey: ["admin", "notices"],
  queryFn: async ({ signal }) =>
    responseData(await api.GET("/api/admin/alerts", { signal })),
  select: ({ alerts }) =>
    [...alerts].sort(
      (first, second) =>
        Date.parse(second.updatedAt || second.createdAt) -
        Date.parse(first.updatedAt || first.createdAt),
    ),
});

export const noticeStatusQuery = (id: string) =>
  queryOptions({
    queryKey: ["admin", "notice-status", id],
    queryFn: async ({ signal }) =>
      responseData(
        await api.GET("/api/alerts/{id}/status", {
          params: { path: { id } },
          signal,
        }),
      ),
  });

export function errorMessage(error: unknown) {
  if (error instanceof Error) {
    const code = "code" in error ? error.code : undefined;
    if (
      error.name === "NotAllowedError" ||
      code === "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY"
    ) {
      return "パスキーの操作が完了しませんでした。もう一度お試しください。";
    }
    if (
      error.name === "SecurityError" ||
      code === "ERROR_INVALID_DOMAIN" ||
      code === "ERROR_INVALID_RP_ID"
    ) {
      return "このドメインではパスキーを使えません。pi-poの登録済みドメインから開いてください。";
    }
    if (error.name === "AbortError" || code === "ERROR_CEREMONY_ABORTED")
      return "操作をキャンセルしました。";
    if (error instanceof TypeError && /fetch|network/i.test(error.message)) {
      return "pi-poに接続できません。接続を確認して、もう一度お試しください。";
    }
    if (error.message) return error.message;
  }
  return "処理を完了できませんでした。もう一度お試しください。";
}

export function isActive(user: User) {
  return (
    user.active !== false && user.directoryActive !== false && !user.suspended
  );
}
