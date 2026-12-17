import { ApiError, createPocketApi } from "@pocket/api-client";
import { QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { readToken, removeToken, saveToken } from "./storage";
import type { User } from "./types";

type Session = {
  hydrated: boolean;
  user: User | null;
  token: string | null;
  revision: number;
  expired: boolean;
  enrollmentCode: string;
  setEnrollmentCode: (code: string) => void;
};

export const useSession = create<Session>((set) => ({
  hydrated: false,
  user: null,
  token: null,
  revision: 0,
  expired: false,
  enrollmentCode: "",
  setEnrollmentCode: (enrollmentCode) => set({ enrollmentCode }),
}));

export const isUnauthorized = (error: unknown) =>
  error instanceof ApiError && error.status === 401;
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (attempt, error) =>
        !(error instanceof ApiError && error.status < 500) && attempt < 1,
      staleTime: 1500,
    },
  },
});

let hydration: Promise<void> | undefined;
let storageWrites = Promise.resolve();

function persistToken(token: string | null) {
  const write = storageWrites.then(() =>
    token ? saveToken(token) : removeToken(),
  );
  storageWrites = write.catch(() => {});
  return write;
}

export function restoreToken() {
  hydration ??= readToken().then(
    (token) => useSession.setState({ hydrated: true, token }),
    () => useSession.setState({ hydrated: true }),
  );
  return hydration;
}

export async function clearSession(
  expectedToken: string | null,
  expired = false,
) {
  if (useSession.getState().token !== expectedToken) return;
  useSession.setState((state) => ({
    token: null,
    user: null,
    revision: state.revision + 1,
    expired,
    enrollmentCode: "",
  }));
  queryClient.clear();
  await persistToken(null).catch(() => {});
}

export async function startSession(token: string, user: User) {
  await persistToken(token);
  queryClient.clear();
  useSession.setState((state) => ({
    token,
    user,
    revision: state.revision + 1,
    expired: false,
    enrollmentCode: "",
  }));
}

const baseUrl = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/$/, "");

export function pocketApi(token = useSession.getState().token) {
  return createPocketApi({
    baseUrl,
    credentials: "omit",
    getToken: () => token,
    onUnauthorized: token ? () => clearSession(token, true) : undefined,
  });
}
