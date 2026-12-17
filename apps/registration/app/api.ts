import { createPocketApi, type components } from "@pocket/api-client";
import { queryOptions } from "@tanstack/react-query";

export const api = createPocketApi({ credentials: "same-origin" }).schema;

type Models = components["schemas"];
export type Enrollment = Models["EnrollmentStart"];
export type RegistrationSession = Pick<
  Models["SessionState"],
  "enrollmentUser" | "demoMode" | "entraEnabled"
>;

export function responseData<T>({ data }: { data?: T }): T {
  if (data === undefined)
    throw new Error("pi-poから応答データを取得できませんでした。");
  return data;
}

export const sessionQuery = queryOptions({
  queryKey: ["registration-session"],
  queryFn: async ({ signal }): Promise<RegistrationSession> => {
    const { enrollmentUser, demoMode, entraEnabled } = responseData(
      await api.GET("/api/session", { signal }),
    );
    return { enrollmentUser, demoMode, entraEnabled };
  },
});

export const demoUsersQuery = queryOptions({
  queryKey: ["registration-demo-users"],
  queryFn: async ({ signal }) =>
    responseData(await api.GET("/api/demo/users", { signal })),
});

export function errorMessage(error: unknown) {
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) {
    return "pi-poに接続できません。接続を確認して、もう一度お試しください。";
  }
  if (error instanceof Error && error.message) return error.message;
  return "処理を完了できませんでした。もう一度お試しください。";
}
