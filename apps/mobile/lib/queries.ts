import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { pocketApi, clearSession, queryClient, useSession } from "./session";
import type { GroupDetails, MessagePage, Schema, SessionData } from "./types";
import type { Notice } from "../components/Notices";

function isForeground() {
  if (Platform.OS === "web")
    return (
      typeof document !== "undefined" && document.visibilityState === "visible"
    );
  return AppState.currentState === "active";
}

function useForeground() {
  const [visible, setVisible] = useState(isForeground);
  useEffect(() => {
    const check = () => setVisible(isForeground());
    check();
    if (Platform.OS === "web") {
      document.addEventListener("visibilitychange", check);
      return () => document.removeEventListener("visibilitychange", check);
    }
    const subscription = AppState.addEventListener("change", check);
    return () => subscription.remove();
  }, []);
  return visible;
}

export const keys = {
  notices: (revision: number) => ["notices", revision] as const,
  groups: (revision: number) => ["groups", revision] as const,
  group: (revision: number, id: string | null) =>
    ["group", revision, id] as const,
  recent: (revision: number, id: string | null) =>
    ["recent-messages", revision, id] as const,
  archive: (revision: number, id: string | null) =>
    ["older-messages", revision, id] as const,
};

export function usePocketQueries(
  selectedGroup: string | null,
  selectedNotice: string | null,
  directoryOpen: boolean,
) {
  const hydrated = useSession((state) => state.hydrated);
  const user = useSession((state) => state.user);
  const token = useSession((state) => state.token);
  const revision = useSession((state) => state.revision);
  const foreground = useForeground();

  const session = useQuery({
    queryKey: ["session", revision],
    queryFn: ({ signal }) =>
      pocketApi(token).request<SessionData>("/api/session", { signal }),
    enabled: hydrated,
  });
  useEffect(() => {
    if (!session.data || !token || token !== useSession.getState().token)
      return;
    if (session.data.user) {
      if (
        !user ||
        user.id !== session.data.user.id ||
        user.name !== session.data.user.name ||
        user.role !== session.data.user.role
      ) {
        useSession.setState({ user: session.data.user });
      }
    } else void clearSession(token, true);
  }, [session.data, token, user]);

  const demo = useQuery({
    queryKey: ["demo-users", revision],
    queryFn: ({ signal }) =>
      pocketApi(null).request<Schema["DemoUsers"]>("/api/demo/users", {
        signal,
      }),
    enabled: !user && session.data?.demoMode === true,
  });
  const notices = useQuery({
    queryKey: keys.notices(revision),
    queryFn: async ({ signal }) => {
      const { alerts } = await pocketApi(token).request<Schema["NoticeList"]>(
        "/api/alerts",
        { signal },
      );
      const cached = new Map(
        queryClient
          .getQueryData<Notice[]>(keys.notices(revision))
          ?.map((item) => [item.id, item]),
      );
      return alerts.map((item) => {
        const prior = cached.get(item.id);
        return !item.readAt &&
          prior?.readAt &&
          prior.updatedAt === item.updatedAt
          ? { ...item, readAt: prior.readAt }
          : item;
      });
    },
    enabled: !!user,
    refetchInterval: foreground ? 7000 : false,
  });
  const groups = useQuery({
    queryKey: keys.groups(revision),
    queryFn: async ({ signal }) =>
      (
        await pocketApi(token).request<Schema["GroupList"]>("/api/groups", {
          signal,
        })
      ).groups,
    enabled: !!user,
    refetchInterval: foreground ? 7000 : false,
  });
  const directory = useQuery({
    queryKey: ["directory", revision],
    queryFn: async ({ signal }) =>
      (
        await pocketApi(token).request<Schema["EmployeeList"]>(
          "/api/directory",
          { signal },
        )
      ).users,
    enabled: !!user && directoryOpen,
  });
  const group = useQuery({
    queryKey: keys.group(revision, selectedGroup),
    queryFn: ({ signal }) =>
      pocketApi(token).request<GroupDetails>(`/api/groups/${selectedGroup}`, {
        signal,
      }),
    enabled: !!user && !!selectedGroup,
    refetchInterval: foreground ? 7000 : false,
  });
  const recent = useQuery({
    queryKey: keys.recent(revision, selectedGroup),
    queryFn: ({ signal }) =>
      pocketApi(token).request<MessagePage>(
        `/api/groups/${selectedGroup}/messages`,
        { signal },
      ),
    enabled: !!user && !!selectedGroup,
    refetchInterval: foreground ? 3000 : false,
  });
  const archive = useInfiniteQuery({
    queryKey: keys.archive(revision, selectedGroup),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const before = pageParam ?? recent.data?.nextBefore;
      if (!before) return { messages: [], nextBefore: null };
      return pocketApi(token).request<MessagePage>(
        `/api/groups/${selectedGroup}/messages?before=${encodeURIComponent(before)}`,
        { signal },
      );
    },
    getNextPageParam: (previous) => previous.nextBefore ?? undefined,
    enabled: false,
  });

  const notice = notices.data?.find((item) => item.id === selectedNotice);
  const noticeId = notice?.id;
  const noticeVersion = notice?.updatedAt;
  const noticeReadAt = notice?.readAt;
  useEffect(() => {
    if (!user || !foreground || !noticeId || !noticeVersion || noticeReadAt)
      return;
    const aborter = new AbortController();
    void pocketApi(token)
      .request<{ readAt: string | null }>(`/api/alerts/${noticeId}/read`, {
        method: "POST",
        body: { updatedAt: noticeVersion },
        signal: aborter.signal,
      })
      .then(({ readAt }) => {
        if (
          !readAt ||
          aborter.signal.aborted ||
          revision !== useSession.getState().revision
        )
          return;
        queryClient.setQueryData<Notice[]>(keys.notices(revision), (existing) =>
          existing?.map((item) =>
            item.id === noticeId && item.updatedAt === noticeVersion
              ? { ...item, readAt }
              : item,
          ),
        );
      })
      .catch(() => {});
    return () => aborter.abort();
  }, [
    foreground,
    user,
    noticeId,
    noticeVersion,
    noticeReadAt,
    token,
    revision,
    notices.dataUpdatedAt,
  ]);

  const lastMessage = recent.data?.messages.at(-1)?.id;
  useEffect(() => {
    if (!user || !foreground || !selectedGroup || !lastMessage) return;
    const aborter = new AbortController();
    void pocketApi(token)
      .request(`/api/groups/${selectedGroup}/read`, {
        method: "POST",
        body: { messageId: lastMessage },
        signal: aborter.signal,
      })
      .then(() => {
        if (
          !aborter.signal.aborted &&
          revision === useSession.getState().revision
        ) {
          void queryClient.invalidateQueries({
            queryKey: keys.groups(revision),
          });
        }
      })
      .catch(() => {});
    return () => aborter.abort();
  }, [
    foreground,
    user,
    selectedGroup,
    lastMessage,
    token,
    revision,
    recent.dataUpdatedAt,
  ]);

  return {
    hydrated,
    session,
    demo,
    user,
    notices,
    groups,
    directory,
    group,
    recent,
    archive,
    notice,
    token,
    revision,
  };
}
