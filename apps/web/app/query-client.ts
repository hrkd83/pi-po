import { QueryClient } from "@tanstack/react-query";
import { sessionQuery } from "./api";

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

export async function hasAdminSession() {
  const session = await queryClient
    .ensureQueryData(sessionQuery)
    .catch(() => null);
  return session?.user?.role === "admin";
}
