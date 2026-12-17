import { zodResolver } from "@hookform/resolvers/zod";
import { ApiError } from "@pocket/api-client";
import { colors, piPoLogoSvg, piPoWordmarkSvg } from "@pocket/design-tokens";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import {
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, { Circle, Path, Polyline, Rect, SvgXml } from "react-native-svg";
import { z } from "zod";
import { NoticeDetail, NoticeFeed, type Notice } from "../components/Notices";
import { PasskeyCheck } from "../components/PasskeyCheck";
import { WelcomeArt } from "../components/WelcomeArt";
import { Sheet } from "../components/Sheet";
import { usePush } from "../lib/push";
import QRScanner from "../components/QRScanner";
import { CaptureGuard } from "../lib/capture-protection";
import { locale } from "../lib/i18n";
import {
  passkeyDiagnostic,
  isConfigurationFailure,
  registrationFailure,
} from "../lib/registrationFailure";
import { extractEnrollmentCode } from "../lib/links";
import {
  removeDeviceNotifications,
  sendLocalNotification,
} from "../lib/notifications";
import { authenticate, register } from "../lib/passkeys";
import { keys, usePocketQueries } from "../lib/queries";
import {
  clearSession,
  pocketApi,
  queryClient,
  startSession,
  useSession,
} from "../lib/session";
import type { Group, Message, MessagePage, User } from "../lib/types";

const C = {
  accent: colors.brand,
  accentDark: colors.brandDark,
  pale: colors.brandSoft,
  bg: colors.background,
  text: colors.ink,
  sub: colors.muted,
  line: colors.line,
  red: colors.danger,
  redPale: "#fff0e8",
};

function time(value: string) {
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

const groupSchema = z.object({
  name: z
    .string()
    .refine(
      (value) => value.trim().length > 0 && value.trim().length <= 100,
      "groups.nameRequired",
    ),
  memberIds: z.array(z.string()).max(999),
});
const enrollmentSchema = z.object({
  code: z
    .string()
    .refine((value) => !!extractEnrollmentCode(value), "auth.codeInvalid"),
});
type GroupForm = z.infer<typeof groupSchema>;
type EnrollmentForm = z.infer<typeof enrollmentSchema>;
type Tab = "alerts" | "groups";

const initials = (name = "") =>
  name
    .trim()
    .split(/[\s　]/)
    .map((x) => x[0])
    .join("")
    .slice(0, 2);
function Icon({
  name,
  size = 22,
  color = C.text,
  stroke = 1.8,
}: {
  name: string;
  size?: number;
  color?: string;
  stroke?: number;
}) {
  const props = {
    stroke: color,
    strokeWidth: stroke,
    fill: "none",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  const paths: Record<string, ReactNode> = {
    bell: (
      <>
        <Path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" {...props} />
        <Path d="M10 21h4" {...props} />
      </>
    ),
    people: (
      <>
        <Circle cx="9" cy="8" r="3.5" {...props} />
        <Path
          d="M2 21v-3a6 6 0 0 1 12 0v3M16 4a4 4 0 0 1 0 8M18 15a5 5 0 0 1 4 5"
          {...props}
        />
      </>
    ),
    check: <Polyline points="5,12 10,17 19,7" {...props} />,
    arrow: (
      <>
        <Path d="M5 12h14M14 6l6 6-6 6" {...props} />
      </>
    ),
    back: (
      <>
        <Path d="M19 12H5M10 6l-6 6 6 6" {...props} />
      </>
    ),
    plus: <Path d="M12 5v14M5 12h14" {...props} />,
    close: <Path d="M6 6l12 12M18 6 6 18" {...props} />,
    shield: (
      <>
        <Path d="M12 2 3 6v6c0 6 9 10 9 10s9-4 9-10V6l-9-4Z" {...props} />
        <Polyline points="8,12 11,15 16,9" {...props} />
      </>
    ),
    clock: (
      <>
        <Circle cx="12" cy="12" r="9" {...props} />
        <Path d="M12 6v6l4 2" {...props} />
      </>
    ),
    key: (
      <>
        <Circle cx="8" cy="8" r="5" {...props} />
        <Path d="m12 12 9 9M16 16l3-3M19 19l3-3" {...props} />
      </>
    ),
    send: (
      <>
        <Path d="m3 3 19 9-19 9 4-9-4-9ZM7 12h15" {...props} />
      </>
    ),
    search: (
      <>
        <Circle cx="10" cy="10" r="6" {...props} />
        <Path d="m15 15 6 6" {...props} />
      </>
    ),
    logout: (
      <>
        <Path d="M9 3H4v18h5M10 12h12M17 7l5 5-5 5" {...props} />
      </>
    ),
    grid: (
      <>
        <Rect x="3" y="3" width="7" height="7" rx="1" {...props} />
        <Rect x="14" y="3" width="7" height="7" rx="1" {...props} />
        <Rect x="3" y="14" width="7" height="7" rx="1" {...props} />
        <Path d="M14 14h3v3h4v4h-7v-3M21 14v2" {...props} />
      </>
    ),
    info: (
      <>
        <Circle cx="12" cy="12" r="9" {...props} />
        <Path d="M12 11v6M12 7v.1" {...props} />
      </>
    ),
    wifi: (
      <>
        <Path
          d="M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M9 16a5 5 0 0 1 6 0"
          {...props}
        />
        <Circle cx="12" cy="20" r="1" fill={color} />
      </>
    ),
    pulse: <Path d="M2 12h5l3-7 4 14 3-7h5" {...props} />,
    sparkle: (
      <>
        <Path
          d="M11 3c.7 4.7 2.3 6.3 7 7-4.7.7-6.3 2.3-7 7-.7-4.7-2.3-6.3-7-7 4.7-.7 6.3-2.3 7-7Z"
          {...props}
        />
        <Path d="M18 14v6m-3-3h6" {...props} />
      </>
    ),
    refresh: <Path d="M21 11a9 9 0 1 0-2.6 7.3M21 4v7h-7" {...props} />,
    chat: (
      <>
        <Path
          d="M20.5 16a4 4 0 0 1-4 4H9l-5 2v-5a4 4 0 0 1-1-3V8a4 4 0 0 1 4-4h9.5a4 4 0 0 1 4 4Z"
          {...props}
        />
        <Path d="M7 10h9M7 14h5" {...props} />
      </>
    ),
    edit: (
      <>
        <Path
          d="M15 5 19 9M5 15 17 3a1.5 1.5 0 0 1 2 0l2 2a1.5 1.5 0 0 1 0 2L9 19l-6 2Z"
          {...props}
        />
      </>
    ),
    chev: <Path d="m9 6 6 6-6 6" {...props} />,
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {paths[name] ?? paths.info}
    </Svg>
  );
}
function Button({
  children,
  onPress,
  secondary = false,
  destructive = false,
  disabled = false,
  loading = false,
  icon,
  small = false,
  testID,
}: {
  children: ReactNode;
  onPress: () => void;
  secondary?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  loading?: boolean;
  icon?: string;
  small?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        secondary && s.buttonSecondary,
        destructive && { backgroundColor: C.red },
        small && s.buttonSmall,
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={secondary ? C.accent : "#fff"} size="small" />
      ) : icon ? (
        <Icon
          name={icon}
          size={small ? 16 : 18}
          color={secondary ? C.accent : "#fff"}
        />
      ) : null}
      <Text
        style={[
          s.buttonText,
          secondary && { color: C.accent },
          small && { fontSize: 12 },
        ]}
      >
        {children}
      </Text>
    </Pressable>
  );
}
function Avatar({
  name,
  size = 40,
  accent = false,
}: {
  name: string;
  size?: number;
  accent?: boolean;
}) {
  return (
    <View
      style={[
        s.avatar,
        { width: size, height: size, borderRadius: size / 2 },
        accent && { backgroundColor: C.accent },
      ]}
    >
      <Text
        style={{
          color: accent ? "#fff" : C.accent,
          fontSize: size > 40 ? 17 : 12,
          fontWeight: "700",
        }}
      >
        {initials(name)}
      </Text>
    </View>
  );
}
function Empty({
  icon = "bell",
  title,
  text,
}: {
  icon?: string;
  title: string;
  text: string;
}) {
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}>
        <Icon name={icon} size={32} color={C.accent} />
      </View>
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptyText}>{text}</Text>
    </View>
  );
}

type PocketScreenProps = {
  tab: Tab;
  selection?: string;
  enrollment?: boolean;
};

export function PocketScreen(props: PocketScreenProps) {
  return (
    <CaptureGuard>
      <PocketScreenContent {...props} />
    </CaptureGuard>
  );
}

function PocketScreenContent({
  tab,
  selection,
  enrollment = false,
}: PocketScreenProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= 960;
  const selectedAlert = tab === "alerts" ? (selection ?? null) : null;
  const selectedGroup = tab === "groups" ? (selection ?? null) : null;
  const [groupForm, setGroupForm] = useState<
    "group" | "members" | "rename" | "leave" | "info" | null
  >(null);
  const [account, setAccount] = useState(false);
  const form = enrollment ? "enroll" : account ? "account" : groupForm;
  const push = usePush();
  const data = usePocketQueries(
    selectedGroup,
    selectedAlert,
    groupForm === "members" || groupForm === "group",
  );
  const {
    user,
    notice,
    revision,
    token,
    group,
    recent,
    archive,
    directory,
    groups,
    notices,
  } = data;
  const enrollmentCode = useSession((state) => state.enrollmentCode);
  const setEnrollmentCode = useSession((state) => state.setEnrollmentCode);
  const expired = useSession((state) => state.expired);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const enrollmentInFlight = useRef(false);
  const [failedCode, setFailedCode] = useState("");
  const [configurationIssue, setConfigurationIssue] = useState(false);
  const failedScan = !!failedCode && failedCode === enrollmentCode;
  const [scanning, setScanning] = useState(false);
  const messageScroll = useRef<FlatList<Message>>(null);
  const nearLatest = useRef(true);
  const pendingMessage = useRef<{
    groupId: string;
    body: string;
    id: string;
  } | null>(null);
  const toastTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const groupFields = useForm<GroupForm>({
    resolver: zodResolver(groupSchema),
    defaultValues: { name: "", memberIds: [] },
  });
  const registration = useForm<EnrollmentForm>({
    resolver: zodResolver(enrollmentSchema),
    defaultValues: { code: enrollmentCode },
  });
  const { reset: resetRegistration } = registration;
  const { reset: resetGroup } = groupFields;
  const memberIds = useWatch({
    name: "memberIds",
    control: groupFields.control,
  });
  const code = useWatch({ name: "code", control: registration.control });
  const alerts = notices.data ?? [];
  const chatGroups = groups.data ?? [];
  const accessError = [group.error, recent.error].some(
    (issue) =>
      issue instanceof ApiError &&
      (issue.status === 403 || issue.status === 404),
  );
  const groupData = accessError ? undefined : group.data;
  const ownId = user?.id;
  const showDetail = !!selection || (wide && tab === "groups");
  const showNoticeDetail = !!notice && tab === "alerts";
  const canLoadOlder = archive.data
    ? archive.hasNextPage
    : !!recent.data?.nextBefore;
  const archiveMessages = (archive.data?.pages ?? [])
    .slice()
    .reverse()
    .flatMap((page) => page.messages);
  const messages = [
    ...new Map(
      [...archiveMessages, ...(recent.data?.messages ?? [])].map((item) => [
        item.id,
        item,
      ]),
    ).values(),
  ];
  const lastMessage = messages.at(-1)?.id;

  useEffect(() => {
    resetRegistration({ code: enrollmentCode });
    setError("");
    setConfirmation("");
  }, [enrollmentCode, resetRegistration]);
  useEffect(
    () => () => {
      if (toastTimeout.current) clearTimeout(toastTimeout.current);
    },
    [],
  );
  useEffect(() => {
    if (!user) {
      setGroupForm(null);
      setAccount(false);
      setDraft("");
      setSearch("");
      setMemberSearch("");
      setToast("");
      pendingMessage.current = null;
      resetGroup({ name: "", memberIds: [] });
    }
  }, [revision, user, resetGroup]);
  useEffect(() => {
    if (accessError) {
      setGroupForm(null);
      setDraft("");
      pendingMessage.current = null;
    }
  }, [accessError]);
  useEffect(() => {
    if (!selectedGroup || !lastMessage || !nearLatest.current) return;
    const timer = setTimeout(
      () => messageScroll.current?.scrollToEnd({ animated: false }),
      0,
    );
    return () => clearTimeout(timer);
  }, [selectedGroup, lastMessage]);

  function notify(message: string) {
    setToast(message);
    if (toastTimeout.current) clearTimeout(toastTimeout.current);
    toastTimeout.current = setTimeout(() => setToast(""), 4500);
  }

  function fail(reason: unknown) {
    if (reason instanceof ApiError) {
      setError(reason.message);
      return;
    }
    if (reason && typeof reason === "object" && "error" in reason) {
      const category = registrationFailure(reason);
      if (
        isConfigurationFailure(category) ||
        category === "auth.registrationPresentation"
      ) {
        setError(
          [t(category), passkeyDiagnostic(reason)].filter(Boolean).join(" "),
        );
        return;
      }
      const key =
        reason.error === "NoCredentials"
          ? "auth.missing"
          : reason.error === "BadConfiguration"
            ? "auth.configuration"
            : reason.error === "NotSupported"
              ? "auth.passkeyError"
              : "auth.notAllowed";
      setError(t(key));
      return;
    }
    if (reason instanceof Error && reason.name === "NotAllowedError")
      setError(t("auth.notAllowed"));
    else if (
      reason instanceof Error &&
      reason.message === t("auth.unsupported")
    )
      setError(t("auth.unsupported"));
    else setError(t("common.networkError"));
  }

  async function login(id?: string) {
    setBusy(true);
    setError("");
    try {
      const api = pocketApi(null);
      let data: { token: string; user: User };
      if (id) {
        data = await api.request("/api/demo/login", {
          method: "POST",
          body: { userId: id, client: "app" },
        });
      } else {
        const challenge = await api.request<{
          options: Parameters<typeof authenticate>[0];
          transactionId: string;
        }>("/api/auth/passkey/options", { method: "POST", body: {} });
        const response = await authenticate(challenge.options);
        data = await api.request("/api/auth/passkey/verify", {
          method: "POST",
          body: {
            transactionId: challenge.transactionId,
            response,
            client: "app",
          },
        });
      }
      await startSession(data.token, data.user);
      setConfirmation("");
      if (enrollment) router.replace("/");
    } catch (reason) {
      if (confirmation && reason instanceof ApiError && reason.status === 401)
        setError(t("auth.beforeApproval"));
      else fail(reason);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    void pocketApi(token)
      .request("/api/logout", { method: "POST", body: {} })
      .catch(() => {});
    await Promise.all([clearSession(token), removeDeviceNotifications()]);
    router.replace("/");
  }

  const sendMutation = useMutation({
    networkMode: "always",
    mutationFn: ({
      groupId,
      body,
      id,
    }: {
      groupId: string;
      body: string;
      id: string;
    }) =>
      pocketApi(token).request<{ message: Message }>(
        `/api/groups/${groupId}/messages`,
        {
          method: "POST",
          body: { body, clientMessageId: id },
        },
      ),
  });

  async function sendMessage() {
    const body = draft.trim();
    if (!body || !selectedGroup || sendMutation.isPending || !ownId) return;
    setError("");
    if (
      pendingMessage.current?.groupId !== selectedGroup ||
      pendingMessage.current.body !== body
    ) {
      pendingMessage.current = {
        groupId: selectedGroup,
        body,
        id: `${ownId}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      };
    }
    try {
      const { message } = await sendMutation.mutateAsync(
        pendingMessage.current,
      );
      if (useSession.getState().revision !== revision) return;
      nearLatest.current = true;
      setDraft((current) => (current.trim() === body ? "" : current));
      pendingMessage.current = null;
      queryClient.setQueryData<MessagePage>(
        keys.recent(revision, selectedGroup),
        (previous) => {
          if (previous?.messages.some((item) => item.id === message.id))
            return previous;
          return {
            messages: [...(previous?.messages ?? []), message],
            nextBefore: previous?.nextBefore ?? null,
          };
        },
      );
      void queryClient.invalidateQueries({ queryKey: keys.groups(revision) });
    } catch (reason) {
      fail(reason);
    }
  }

  function openGroupForm() {
    groupFields.reset({ name: "", memberIds: [] });
    setMemberSearch("");
    setError("");
    setGroupForm("group");
  }

  function manageMembers() {
    if (!groupData) return;
    groupFields.reset({
      name: groupData.group.name,
      memberIds: groupData.members
        .map((member) => member.id)
        .filter((id) => id !== ownId),
    });
    setMemberSearch("");
    setError("");
    setGroupForm("members");
  }

  function renameGroup() {
    if (!groupData?.canManage) return;
    groupFields.reset({ name: groupData.group.name, memberIds: [] });
    setError("");
    setGroupForm("rename");
  }

  const leave = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      await pocketApi(token).request(`/api/groups/${selectedGroup}/leave`, {
        method: "POST",
      });
    },
    onSuccess: () => {
      if (useSession.getState().revision !== revision) return;
      setGroupForm(null);
      setDraft("");
      pendingMessage.current = null;
      queryClient.setQueryData<Group[]>(keys.groups(revision), (current) =>
        current?.filter((item) => item.id !== selectedGroup),
      );
      for (const key of [keys.group, keys.recent, keys.archive]) {
        queryClient.removeQueries({ queryKey: key(revision, selectedGroup) });
      }
      router.replace("/groups");
      void queryClient.invalidateQueries({ queryKey: keys.groups(revision) });
    },
    onError: fail,
  });

  const groupMutation = useMutation({
    networkMode: "always",
    mutationFn: (fields: GroupForm) => {
      if (groupForm === "rename" && selectedGroup) {
        return pocketApi(token).request<{ group: Group }>(
          `/api/groups/${selectedGroup}`,
          {
            method: "PATCH",
            body: { name: fields.name.trim() },
          },
        );
      }
      if (groupForm === "members" && selectedGroup && ownId) {
        return pocketApi(token).request<{ group: Group }>(
          `/api/groups/${selectedGroup}/members`,
          {
            method: "PUT",
            body: { memberIds: [ownId, ...fields.memberIds] },
          },
        );
      }
      return pocketApi(token).request<{ group: Group }>("/api/groups", {
        method: "POST",
        body: { name: fields.name.trim(), memberIds: fields.memberIds },
      });
    },
  });
  const submitGroup = groupFields.handleSubmit(async (fields) => {
    setError("");
    try {
      const { group: changed } = await groupMutation.mutateAsync(fields);
      if (useSession.getState().revision !== revision) return;
      await queryClient.invalidateQueries({ queryKey: keys.groups(revision) });
      if (groupForm === "members" || groupForm === "rename") {
        void queryClient.invalidateQueries({
          queryKey: keys.group(revision, changed.id),
        });
        notify(t(groupForm === "rename" ? "groups.renamed" : "groups.updated"));
      } else {
        router.push({ pathname: "/groups/[id]", params: { id: changed.id } });
      }
      setGroupForm(null);
    } catch (reason) {
      fail(reason);
    }
  });

  const enroll = registration.handleSubmit(async (fields) => {
    const submitted = extractEnrollmentCode(fields.code);
    if (!submitted || checking || enrollmentInFlight.current) return;
    if (submitted === failedCode) {
      setError(t("auth.registrationSame"));
      return;
    }
    setConfigurationIssue(false);
    enrollmentInFlight.current = true;
    setBusy(true);
    setError("");
    let phase: "options" | "create" | "register" = "options";
    try {
      const api = pocketApi(null);
      const data = await api.request<{
        options: Parameters<typeof register>[0];
        transactionId: string;
        confirmationCode: string;
      }>("/api/enrollment/options", {
        method: "POST",
        body: { code: submitted },
      });
      phase = "create";
      const response = await register(data.options);
      phase = "register";
      const result = await api.request<{ confirmationCode?: string }>(
        "/api/enrollment/register",
        {
          method: "POST",
          body: { transactionId: data.transactionId, response },
        },
      );
      setConfirmation(result.confirmationCode ?? data.confirmationCode);
      resetRegistration({ code: "" });
    } catch (reason) {
      if (
        phase !== "options" ||
        (reason instanceof ApiError && [400, 409, 410].includes(reason.status))
      ) {
        setFailedCode(submitted);
        resetRegistration({ code: "" });
      }
      if (phase === "create") {
        const category = registrationFailure(reason);
        const code = passkeyDiagnostic(reason);
        setConfigurationIssue(isConfigurationFailure(category));
        setError(
          [t(category), code && t("auth.diagnosticLabel", { code })]
            .filter(Boolean)
            .join("\n"),
        );
      } else if (phase === "register" && !(reason instanceof ApiError))
        setError(t("auth.registrationNetwork"));
      else fail(reason);
    } finally {
      enrollmentInFlight.current = false;
      setBusy(false);
    }
  });

  function closeForm() {
    if (busy || groupMutation.isPending || leave.isPending) return;
    setError("");
    setAccount(false);
    setGroupForm(null);
    if (enrollment) {
      setEnrollmentCode("");
      router.replace("/");
    }
  }

  function openEnrollment(scannedCode = "") {
    setError("");
    if (scannedCode && scannedCode === failedCode) {
      setError(t("auth.registrationSame"));
      return;
    }
    setEnrollmentCode(scannedCode);
    if (!enrollment) router.push("/enroll");
  }

  async function testNotification() {
    try {
      await sendLocalNotification();
      setAccount(false);
      notify(t("notifications.scheduled"));
    } catch {
      setError(t("notifications.denied"));
    }
  }

  function beginMessage(item: Message, index: number) {
    const mine = item.authorId === ownId;
    const previous = messages[index - 1];
    const dayChanged =
      !previous ||
      new Date(previous.createdAt).toDateString() !==
        new Date(item.createdAt).toDateString();
    const sameAuthor = !dayChanged && previous.authorId === item.authorId;
    return (
      <>
        {dayChanged && (
          <View style={s.chatDate}>
            <Text style={s.chatDateText}>
              {new Intl.DateTimeFormat(locale, {
                month: "long",
                day: "numeric",
                weekday: "short",
              }).format(new Date(item.createdAt))}
            </Text>
          </View>
        )}
        <View
          style={[
            s.messageRow,
            mine && { justifyContent: "flex-end" },
            sameAuthor && { marginTop: 4 },
          ]}
        >
          {!mine && (
            <View style={{ width: 32 }}>
              {!sameAuthor && <Avatar name={item.author} size={30} />}
            </View>
          )}
          <View
            style={{
              maxWidth: "83%",
              alignItems: mine ? "flex-end" : "flex-start",
            }}
          >
            {!mine && !sameAuthor && (
              <Text style={s.messageAuthor}>{item.author}</Text>
            )}
            <View style={[s.messageBubble, mine && s.messageBubbleMine]}>
              <Text
                selectable={false}
                style={[s.messageText, mine && { color: "#fff" }]}
              >
                {item.body}
              </Text>
            </View>
            <Text style={[s.messageTime, mine && { textAlign: "right" }]}>
              {time(item.createdAt)}
            </Text>
          </View>
        </View>
      </>
    );
  }

  function openNotice(item: Notice) {
    router.push({ pathname: "/notices/[id]", params: { id: item.id } });
  }

  function openGroup(item: Group) {
    router.push({ pathname: "/groups/[id]", params: { id: item.id } });
  }

  function openTab(target: Tab) {
    router.replace(target === "alerts" ? "/" : "/groups");
    setError("");
  }

  const header = (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="pi-po（ピーポ）"
    >
      <SvgXml xml={piPoLogoSvg} width={119} height={34} />
    </View>
  );
  const roleLabel = (member: User) =>
    t(member.role === "admin" ? "common.adminRole" : "common.memberRole");
  const alertBadges = alerts.some((item) => !item.readAt);
  const unreadGroups = chatGroups.reduce(
    (sum, item) => sum + item.unreadCount,
    0,
  );
  const shownGroups = chatGroups.filter((item) =>
    item.name
      .toLocaleLowerCase(locale)
      .includes(search.trim().toLocaleLowerCase(locale)),
  );
  const matchingEmployees = (directory.data ?? []).filter(
    (item) =>
      item.id !== ownId &&
      `${item.name}${item.department ?? ""}`
        .toLocaleLowerCase(locale)
        .includes(memberSearch.trim().toLocaleLowerCase(locale)),
  );

  function renderError(message: string) {
    return (
      <Text accessibilityRole="alert" style={s.errorInline}>
        {message}
      </Text>
    );
  }

  function renderModal() {
    if (!form || (accessError && groupForm)) return null;
    const titles = {
      enroll: "auth.enroll",
      group: "groups.createTitle",
      members: "groups.manage",
      info: "groups.settings",
      rename: "groups.rename",
      leave: "groups.leave",
      account: "common.accountMenu",
    };
    return (
      <Sheet
        title={t(titles[form])}
        close={closeForm}
        closeIcon={<Icon name="close" size={18} />}
      >
        {form === "account" && user && (
          <>
            <View style={s.identity}>
              <Avatar name={user.name} accent size={50} />
              <View style={{ flex: 1 }}>
                <Text style={s.memberName}>{user.name}</Text>
                <Text style={s.caption}>{roleLabel(user)}</Text>
              </View>
            </View>
            {Platform.OS !== "web" && (
              <>
                <View style={s.pushSettings}>
                  <Icon name="bell" size={21} color={C.accent} />
                  <Text style={s.fieldLabel}>{t("notifications.title")}</Text>
                </View>
                {Platform.OS === "ios" && (
                  <>
                    <Text style={s.formHelp} accessibilityLiveRegion="polite">
                      {t(
                        push.status === "denied"
                          ? "notifications.permission"
                          : `notifications.${push.status}`,
                      )}
                    </Text>
                    {push.status === "denied" ? (
                      <Button
                        small
                        onPress={() =>
                          void Linking.openSettings().catch(() =>
                            setError(t("common.settingsError")),
                          )
                        }
                      >
                        {t("notifications.openSettings")}
                      </Button>
                    ) : (
                      (push.status === "failed" ||
                        push.status === "unconfigured") && (
                        <Button small onPress={push.retry}>
                          {t("notifications.retry")}
                        </Button>
                      )
                    )}
                  </>
                )}
                <Button
                  icon="bell"
                  secondary
                  onPress={() => void testNotification()}
                >
                  {t("notifications.test")}
                </Button>
                <Text style={s.formHelp}>{t("notifications.localHelp")}</Text>
              </>
            )}
            <View style={s.loginDivider} />
            <Pressable
              accessibilityRole="button"
              testID="logout"
              style={s.destructiveAction}
              onPress={() => void logout()}
            >
              <Icon name="logout" size={19} color={C.red} />
              <Text style={s.destructiveText}>{t("common.logout")}</Text>
            </Pressable>
          </>
        )}
        {form === "info" && groupData && (
          <>
            <View style={s.identity}>
              <View style={s.groupAvatar}>
                <Icon name="people" color={C.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.memberName}>{groupData.group.name}</Text>
                <Text style={s.caption}>
                  {t("groups.membersCount", {
                    count: groupData.members.length,
                  })}
                </Text>
              </View>
            </View>
            {groupData.canManage && (
              <View style={s.manageButtons}>
                <Button
                  testID="rename-group"
                  secondary
                  icon="edit"
                  onPress={renameGroup}
                >
                  {t("groups.rename")}
                </Button>
                <Button
                  testID="manage-members"
                  secondary
                  icon="people"
                  onPress={manageMembers}
                >
                  {t("groups.manage")}
                </Button>
              </View>
            )}
            {groupData.members.map((member) => (
              <View key={member.id} style={s.memberRow}>
                <Avatar name={member.name} />
                <View style={{ flex: 1 }}>
                  <Text style={s.memberName}>{member.name}</Text>
                  <Text style={s.caption}>
                    {member.department || t("groups.employee")}
                  </Text>
                </View>
                {member.membershipRole === "admin" && (
                  <Text style={s.caption}>{t("groups.owner")}</Text>
                )}
              </View>
            ))}
            <Pressable
              testID="leave-group"
              accessibilityRole="button"
              onPress={() => setGroupForm("leave")}
              style={s.destructiveAction}
            >
              <Icon name="logout" size={19} color={C.red} />
              <Text style={s.destructiveText}>{t("groups.leave")}</Text>
            </Pressable>
          </>
        )}
        {form === "leave" && groupData && (
          <>
            <Text style={s.memberName}>
              {t("groups.leaveQuestion", { name: groupData.group.name })}
            </Text>
            <Text style={s.formHelp}>{t("groups.leaveHelp")}</Text>
            {groupData.canManage && groupData.members.length > 1 && (
              <Text style={s.formHelp}>{t("groups.leaveAdmin")}</Text>
            )}
            <View style={s.manageButtons}>
              <Button
                destructive
                testID="confirm-leave"
                loading={leave.isPending}
                onPress={() => {
                  setError("");
                  leave.mutate();
                }}
              >
                {t("groups.leaveNow")}
              </Button>
              <Button
                secondary
                disabled={leave.isPending}
                onPress={() => {
                  setError("");
                  setGroupForm("info");
                }}
              >
                {t("common.cancel")}
              </Button>
            </View>
          </>
        )}
        {form === "enroll" &&
          (confirmation ? (
            <>
              <View style={[s.emptyIcon, { alignSelf: "center" }]}>
                <Icon name="check" size={30} color={C.accent} />
              </View>
              <Text style={[s.emptyTitle, { textAlign: "center" }]}>
                {t("auth.approve")}
              </Text>
              <Text style={s.formHelp}>{t("auth.approveHelp")}</Text>
              <View style={s.confirmCode}>
                <Text style={s.confirmCodeText}>{confirmation}</Text>
              </View>
              <Button onPress={() => void login()} icon="key" loading={busy}>
                {t("auth.loginAfterApproval")}
              </Button>
            </>
          ) : failedScan ? (
            <>
              <Text style={s.fieldLabel}>{t("auth.registrationReset")}</Text>
              {configurationIssue && (
                <Text style={s.formHelp}>{t("auth.registrationSupport")}</Text>
              )}
              <Text style={s.formHelp}>{t("auth.registrationHelp")}</Text>
              <Button
                icon="grid"
                onPress={() =>
                  Platform.OS === "web" ? openEnrollment() : setScanning(true)
                }
              >
                {t(
                  Platform.OS === "web"
                    ? "auth.enter"
                    : "auth.registrationRescan",
                )}
              </Button>
            </>
          ) : (
            <>
              {enrollmentCode ? (
                <>
                  <View style={[s.emptyIcon, { alignSelf: "center" }]}>
                    <Icon name="grid" color={C.accent} size={32} />
                  </View>
                  <Text style={s.fieldLabel}>{t("auth.qrReady")}</Text>
                  <Text style={s.formHelp}>{t("auth.qrHelp")}</Text>
                </>
              ) : (
                <>
                  <View style={[s.infoBox, { marginBottom: 24 }]}>
                    <Icon name="shield" color={C.accent} />
                    <Text style={s.infoText}>{t("auth.codeIntro")}</Text>
                  </View>
                  <Text style={s.fieldLabel}>{t("auth.code")}</Text>
                  <Controller
                    control={registration.control}
                    name="code"
                    render={({ field, fieldState }) => (
                      <>
                        <TextInput
                          testID="enrollment-code"
                          style={s.input}
                          value={field.value}
                          onChangeText={field.onChange}
                          onBlur={field.onBlur}
                          placeholder={t("auth.codePlaceholder")}
                          placeholderTextColor={C.sub}
                          autoCapitalize="none"
                          autoCorrect={false}
                          accessibilityLabel={t("auth.code")}
                        />
                        {fieldState.error?.message &&
                          renderError(t(fieldState.error.message))}
                      </>
                    )}
                  />
                  <Text style={s.formHelp}>{t("auth.codeHelp")}</Text>
                </>
              )}
              <Button
                onPress={enroll}
                icon="key"
                loading={busy}
                disabled={!code?.trim()}
              >
                {t("auth.createKey")}
              </Button>
            </>
          ))}
        {(groupForm === "group" ||
          groupForm === "members" ||
          groupForm === "rename") && (
          <>
            {groupForm !== "members" && (
              <>
                <Text style={s.fieldLabel}>{t("groups.name")}</Text>
                <Controller
                  control={groupFields.control}
                  name="name"
                  render={({ field, fieldState }) => (
                    <>
                      <TextInput
                        testID="group-name"
                        style={s.input}
                        value={field.value}
                        onChangeText={field.onChange}
                        onBlur={field.onBlur}
                        placeholder={t("groups.nameExample")}
                        placeholderTextColor={C.sub}
                        maxLength={100}
                        accessibilityLabel={t("groups.name")}
                      />
                      {fieldState.error?.message &&
                        renderError(t(fieldState.error.message))}
                    </>
                  )}
                />
                <View style={{ height: 24 }} />
              </>
            )}
            {groupForm !== "rename" && (
              <>
                <View style={[s.row, { marginBottom: 12 }]}>
                  <Text style={s.fieldLabel}>{t("groups.members")}</Text>
                  <Text style={s.caption}>
                    {t("groups.selected", { count: memberIds?.length ?? 0 })}
                  </Text>
                </View>
                <View style={[s.searchBox, { marginTop: 0, marginBottom: 8 }]}>
                  <Icon name="search" size={17} color={C.sub} />
                  <TextInput
                    accessibilityLabel={t("groups.memberSearch")}
                    style={s.searchInput}
                    value={memberSearch}
                    onChangeText={setMemberSearch}
                    placeholder={t("groups.memberSearchHint")}
                    placeholderTextColor={C.sub}
                  />
                </View>
                {directory.isLoading && <ActivityIndicator color={C.accent} />}
                {directory.isError && (
                  <>
                    {renderError(t("groups.memberLoadError"))}
                    <Button
                      secondary
                      small
                      onPress={() => void directory.refetch()}
                    >
                      {t("common.retry")}
                    </Button>
                  </>
                )}
                <Controller
                  control={groupFields.control}
                  name="memberIds"
                  render={({ field }) => (
                    <>
                      {directory.isSuccess && !matchingEmployees.length && (
                        <Text style={s.formHelp}>{t("groups.noMatches")}</Text>
                      )}
                      {matchingEmployees.map((item) => {
                        const checked = field.value.includes(item.id);
                        return (
                          <Pressable
                            key={item.id}
                            testID={`member-${item.id}`}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked }}
                            onPress={() =>
                              field.onChange(
                                checked
                                  ? field.value.filter((id) => id !== item.id)
                                  : [...field.value, item.id],
                              )
                            }
                            style={s.memberRow}
                          >
                            <Avatar name={item.name} />
                            <View style={{ flex: 1 }}>
                              <Text style={s.memberName}>{item.name}</Text>
                              <Text style={s.caption}>
                                {item.department ||
                                  t(
                                    item.role === "admin"
                                      ? "common.adminRole"
                                      : "groups.employee",
                                  )}
                              </Text>
                            </View>
                            <View
                              style={[s.checkbox, checked && s.checkboxChecked]}
                            >
                              {checked && (
                                <Icon name="check" size={15} color="#fff" />
                              )}
                            </View>
                          </Pressable>
                        );
                      })}
                    </>
                  )}
                />
                <View style={{ height: 22 }} />
              </>
            )}
            <Button
              testID="submit-group"
              onPress={submitGroup}
              loading={groupMutation.isPending}
              disabled={
                groupForm !== "rename" &&
                (directory.isError || directory.isLoading)
              }
              icon={groupForm === "group" ? "plus" : "check"}
            >
              {t(groupForm === "group" ? "groups.submit" : "groups.save")}
            </Button>
          </>
        )}
        {!!error && renderError(error)}
      </Sheet>
    );
  }

  function renderLogin() {
    return (
      <View style={s.app}>
        <StatusBar style="dark" />
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[s.loginScroll, wide && s.loginScrollWide]}
        >
          <View style={[s.loginTop, wide && s.loginTopWide]}>
            {wide ? (
              header
            ) : (
              <View
                accessible
                accessibilityRole="image"
                accessibilityLabel="pi-po（ピーポ）"
              >
                <SvgXml xml={piPoWordmarkSvg} width={123} height={51} />
              </View>
            )}
          </View>
          <View style={[s.loginLayout, wide && s.loginLayoutWide]}>
            <View style={[s.loginHero, wide && s.loginHeroWide]}>
              <View style={[s.art, wide && s.artWide]}>
                <WelcomeArt />
              </View>
              <Text
                accessibilityRole="header"
                style={[s.heroTitle, wide && s.heroTitleWide]}
              >
                {t("notices.tagline")}
              </Text>
              <Text style={s.heroBody}>{t("notices.hero")}</Text>
            </View>
            <View style={[s.loginPanel, wide && s.loginPanelWide]}>
              {wide && (
                <Text accessibilityRole="header" style={s.loginTitle}>
                  {t("auth.title")}
                </Text>
              )}
              <Button
                testID="passkey-login"
                disabled={checking}
                onPress={() => void login()}
                loading={busy}
                icon="key"
              >
                {t("auth.passkey")}
              </Button>
              <Text style={s.loginDescription}>
                {t("auth.deviceExplanation")}
              </Text>
              {!!error && !enrollment && renderError(error)}
              {expired && !error && renderError(t("common.sessionExpired"))}
              {data.session.isError && (
                <>
                  {renderError(t("common.unavailable"))}
                  <Button secondary onPress={() => void data.session.refetch()}>
                    {t("common.retry")}
                  </Button>
                </>
              )}
              <View style={s.loginDivider} />
              <Text style={s.fieldLabel}>{t("auth.first")}</Text>
              <Text style={s.formHelp}>{t("auth.firstExplanation")}</Text>
              {Platform.OS !== "web" ? (
                <>
                  <Button
                    icon="grid"
                    secondary
                    testID="scan-enrollment"
                    disabled={busy || checking}
                    onPress={() => {
                      setError("");
                      setScanning(true);
                    }}
                  >
                    {t("auth.scan")}
                  </Button>
                  <Pressable
                    accessibilityRole="button"
                    disabled={checking || busy}
                    onPress={() => openEnrollment()}
                    style={s.inlineAction}
                  >
                    <Text style={s.inlineActionLabel}>
                      {t("auth.idFallback")}
                    </Text>
                    <Icon name="chev" size={15} color={C.sub} />
                  </Pressable>
                  {!enrollment && (
                    <PasskeyCheck disabled={busy} onBusyChange={setChecking} />
                  )}
                </>
              ) : (
                <Button icon="grid" secondary onPress={() => openEnrollment()}>
                  {t("auth.enter")}
                </Button>
              )}
              {data.session.data?.demoMode && (
                <View style={s.demoArea}>
                  <Text style={s.demoLabel}>{t("auth.demo")}</Text>
                  {(data.demo.data?.users ?? []).map((member) => (
                    <Pressable
                      testID={`demo-login-${member.id}`}
                      accessibilityRole="button"
                      key={member.id}
                      disabled={busy}
                      onPress={() => void login(member.id)}
                      style={({ pressed }) => [
                        s.demoUser,
                        pressed && { backgroundColor: C.pale },
                      ]}
                    >
                      <Avatar name={member.name} size={35} />
                      <View style={{ flex: 1 }}>
                        <Text style={s.demoName}>{member.name}</Text>
                        <Text style={s.demoRole}>{roleLabel(member)}</Text>
                      </View>
                      <Icon name="arrow" color={C.accent} size={18} />
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          </View>
        </ScrollView>
        {renderModal()}
        <QRScanner
          visible={scanning}
          onClose={() => setScanning(false)}
          onScan={(value) => {
            const extracted = extractEnrollmentCode(value);
            setScanning(false);
            if (extracted) openEnrollment(extracted);
            else setError(t("auth.invalidQR"));
          }}
        />
      </View>
    );
  }

  function renderGroupList() {
    return (
      <View
        style={[
          s.listPane,
          wide ? { width: 354, borderRightWidth: 1 } : { flex: 1 },
        ]}
      >
        <View style={s.listHead}>
          <View style={s.row}>
            <Text accessibilityRole="header" style={s.listTitle}>
              {t("groups.tab")}
            </Text>
            <Pressable
              testID="new-group"
              accessibilityRole="button"
              accessibilityLabel={t("groups.create")}
              onPress={openGroupForm}
              style={s.addButton}
            >
              <Icon name="plus" color="#fff" size={24} />
            </Pressable>
          </View>
          <View style={s.searchBox}>
            <Icon name="search" size={17} color={C.sub} />
            <TextInput
              accessibilityLabel={t("groups.search")}
              style={s.searchInput}
              placeholder={t("groups.search")}
              placeholderTextColor={C.sub}
              value={search}
              onChangeText={setSearch}
            />
          </View>
        </View>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={s.listScroll}
          keyboardShouldPersistTaps="handled"
        >
          {(groups.isError || groups.isPaused) && (
            <View>
              {renderError(t("groups.loadError"))}
              <Button small secondary onPress={() => void groups.refetch()}>
                {t("common.retry")}
              </Button>
            </View>
          )}
          <View style={s.listSection}>
            <Text style={s.listSectionText}>{t("groups.joined")}</Text>
            <Text style={s.caption}>
              {t("groups.count", { count: shownGroups.length })}
            </Text>
          </View>
          {shownGroups.map((item) => (
            <Pressable
              key={item.id}
              testID={`group-${item.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected: selectedGroup === item.id }}
              onPress={() => openGroup(item)}
              style={({ pressed }) => [
                s.groupItem,
                selectedGroup === item.id && s.groupItemActive,
                pressed && { opacity: 0.7 },
              ]}
            >
              <View style={s.groupAvatar}>
                <Icon name="people" color={C.accent} size={20} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={s.row}>
                  <Text
                    style={[s.groupItemTitle, { flex: 1 }]}
                    numberOfLines={1}
                  >
                    {item.name}
                  </Text>
                  <Text style={s.tiny}>
                    {item.lastMessage ? time(item.lastMessage.createdAt) : ""}
                  </Text>
                </View>
                <View style={s.row}>
                  <Text
                    style={[s.groupItemPreview, { flex: 1 }]}
                    numberOfLines={1}
                  >
                    {item.lastMessage
                      ? `${item.lastMessage.author}：${item.lastMessage.body}`
                      : t("groups.emptyMessage")}
                  </Text>
                  {item.unreadCount > 0 && (
                    <View style={s.unread}>
                      <Text style={s.unreadText}>{item.unreadCount}</Text>
                    </View>
                  )}
                </View>
              </View>
            </Pressable>
          ))}
          {!shownGroups.length && !groups.isPending && !groups.isError && (
            <Empty
              icon="people"
              title={t(search ? "groups.notFound" : "groups.emptyList")}
              text={t(search ? "groups.checkSearch" : "groups.createHelp")}
            />
          )}
          {groups.isLoading && <ActivityIndicator color={C.accent} />}
        </ScrollView>
      </View>
    );
  }

  function renderGroupDetail(): ReactElement {
    if (!selectedGroup)
      return (
        <Empty
          icon="people"
          title={t("groups.choose")}
          text={t("groups.chooseHelp")}
        />
      );
    if (accessError)
      return (
        <View style={s.loading}>{renderError(t("common.accessDenied"))}</View>
      );
    if (!groupData) {
      return group.isError ? (
        <View style={s.loading}>
          {renderError(t("groups.chatLoadError"))}
          <Button secondary onPress={() => void group.refetch()}>
            {t("common.retry")}
          </Button>
        </View>
      ) : (
        <View style={s.loading}>
          <ActivityIndicator color={C.accent} />
        </View>
      );
    }
    return (
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={54}
      >
        <View style={[s.chatHeader, !wide && { paddingHorizontal: 20 }]}>
          <View style={s.groupAvatar}>
            <Icon name="chat" color={C.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.chatTitle} numberOfLines={2}>
              {groupData.group.name}
            </Text>
            <Text style={s.caption}>
              {t("groups.membersCount", { count: groupData.members.length })}
            </Text>
          </View>
          <Pressable
            testID="group-settings"
            accessibilityRole="button"
            accessibilityLabel={t("groups.settings")}
            onPress={() => {
              setError("");
              setGroupForm("info");
            }}
            style={s.iconButton}
          >
            <Icon name="info" color={C.accent} size={23} />
          </Pressable>
        </View>
        <FlatList
          ref={messageScroll}
          style={{ flex: 1 }}
          contentContainerStyle={s.messageContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={({ item, index }) => beginMessage(item, index)}
          onScroll={({
            nativeEvent: { contentOffset, contentSize, layoutMeasurement },
          }) => {
            nearLatest.current =
              contentSize.height - contentOffset.y - layoutMeasurement.height <
              120;
          }}
          scrollEventThrottle={100}
          maintainVisibleContentPosition={
            Platform.OS === "web" ? undefined : { minIndexForVisible: 1 }
          }
          ListHeaderComponent={
            <>
              {(group.isError || (recent.isError && messages.length > 0)) &&
                renderError(t("groups.chatLoadError"))}
              <View style={s.chatIntro}>
                <Icon name="shield" color={C.sub} size={14} />
                <Text style={s.chatIntroText}>{t("groups.private")}</Text>
              </View>
              {canLoadOlder && !recent.isError && (
                <Button
                  secondary
                  small
                  onPress={() => void archive.fetchNextPage()}
                  loading={archive.isFetchingNextPage}
                >
                  {t("groups.more")}
                </Button>
              )}
              {archive.isError && renderError(t("groups.chatLoadError"))}
            </>
          }
          ListEmptyComponent={
            recent.isError ? (
              <>
                {renderError(t("groups.chatLoadError"))}
                <Button secondary small onPress={() => void recent.refetch()}>
                  {t("common.retry")}
                </Button>
              </>
            ) : recent.isPending ? (
              <ActivityIndicator color={C.accent} />
            ) : (
              <Empty
                icon="people"
                title={t("groups.start")}
                text={t("groups.startHelp")}
              />
            )
          }
        />
        <View style={s.composer}>
          <TextInput
            testID="message-input"
            accessibilityLabel={t("groups.message")}
            multiline
            value={draft}
            onChangeText={setDraft}
            placeholder={t("groups.messagePlaceholder")}
            placeholderTextColor={C.sub}
            style={s.composerInput}
            maxLength={4000}
          />
          <Pressable
            testID="send-message"
            accessibilityRole="button"
            accessibilityLabel={t("groups.send")}
            disabled={!draft.trim() || sendMutation.isPending}
            onPress={() => void sendMessage()}
            style={[
              s.sendButton,
              (!draft.trim() || sendMutation.isPending) && { opacity: 0.4 },
            ]}
          >
            {sendMutation.isPending ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Icon name="send" color="#fff" size={21} />
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    );
  }

  function renderNavigation(desktop: boolean) {
    return (
      <View style={desktop ? s.navRail : s.bottomTabs}>
        {(["alerts", "groups"] as const).map((item) => {
          const isNotices = item === "alerts";
          const active = tab === item;
          return (
            <Pressable
              key={item}
              testID={isNotices ? "tab-alerts" : "tab-groups"}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => openTab(item)}
              style={
                desktop ? [s.railItem, active && s.railItemActive] : s.bottomTab
              }
            >
              <View
                style={[
                  !desktop && s.tabIcon,
                  active && !desktop && s.tabIconActive,
                ]}
              >
                <Icon
                  name={isNotices ? "bell" : "chat"}
                  color={active ? C.accent : C.sub}
                  size={23}
                />
                {(isNotices ? alertBadges : unreadGroups > 0) && (
                  <View
                    style={[s.bottomTabDot, !desktop && { right: 13, top: 3 }]}
                  />
                )}
              </View>
              <Text
                style={[
                  desktop ? s.railLabel : s.bottomTabText,
                  active && { color: C.accent, fontWeight: "700" },
                ]}
              >
                {t(isNotices ? "notices.tab" : "groups.tab")}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  if (!data.hydrated || (data.session.isLoading && !user)) {
    return (
      <View style={[s.app, s.loading]}>
        {header}
        <ActivityIndicator color={C.accent} style={{ marginTop: 30 }} />
        <Text style={[s.caption, { marginTop: 16 }]}>
          {t("common.connecting")}
        </Text>
      </View>
    );
  }
  if (!user) return renderLogin();
  return (
    <View style={s.app}>
      <StatusBar style="dark" />
      {(!showDetail || wide) && (
        <View style={[s.appHeader, { paddingHorizontal: wide ? 36 : 20 }]}>
          {header}
          <Pressable
            testID="account-menu"
            accessibilityRole="button"
            accessibilityLabel={t("common.accountMenu")}
            style={s.profile}
            onPress={() => {
              setError("");
              setAccount(true);
            }}
          >
            {wide && (
              <View>
                <Text style={s.profileName}>{user.name}</Text>
                <Text style={s.profileRole}>{roleLabel(user)}</Text>
              </View>
            )}
            <View>
              <Avatar name={user.name} size={36} />
              {Platform.OS === "ios" &&
                ["denied", "failed", "unconfigured"].includes(push.status) && (
                  <View style={s.warningDot} />
                )}
            </View>
          </Pressable>
        </View>
      )}
      <View style={[s.mainWrapper, wide && { padding: 29 }]}>
        {!!error && !form && (
          <View accessibilityRole="alert" style={s.errorBanner}>
            <Icon name="info" color={C.red} size={18} />
            <Text style={s.errorBannerText}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.close")}
              onPress={() => setError("")}
            >
              <Icon name="close" color={C.red} size={17} />
            </Pressable>
          </View>
        )}
        <View style={[s.workspace, wide && s.workspaceWide]}>
          {wide && renderNavigation(true)}
          <NoticeFeed
            notices={alerts}
            selectedId={selectedAlert}
            open={openNotice}
            connected={notices.isSuccess && !notices.isPaused}
            refreshing={notices.isFetching}
            failed={notices.isError || notices.isPaused}
            refresh={() => notices.refetch()}
            showBesideDetail={wide && !!selection}
            hidden={tab !== "alerts" || (!wide && showDetail)}
            Icon={Icon}
          />
          {tab === "groups" && (wide || !selection) && renderGroupList()}
          {showDetail && (
            <View style={s.detailPane}>
              {!wide && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("common.back")}
                  onPress={() => openTab(tab)}
                  style={s.backBar}
                >
                  <Icon name="back" size={19} color={C.accent} />
                  <Text style={s.backText}>
                    {t(tab === "alerts" ? "notices.back" : "groups.back")}
                  </Text>
                </Pressable>
              )}
              {tab === "groups" ? (
                renderGroupDetail()
              ) : showNoticeDetail && notice ? (
                <NoticeDetail notice={notice} Icon={Icon} />
              ) : notices.isPending ? (
                <View style={s.loading}>
                  <ActivityIndicator color={C.accent} />
                </View>
              ) : (
                <View style={s.loading}>
                  {renderError(
                    t(
                      notices.isError
                        ? "notices.loadError"
                        : "common.accessDenied",
                    ),
                  )}
                  <Button secondary onPress={() => void notices.refetch()}>
                    {t("common.retry")}
                  </Button>
                </View>
              )}
            </View>
          )}
        </View>
      </View>
      {!wide && !selectedGroup && renderNavigation(false)}
      {!!toast && (
        <View
          accessibilityRole="status"
          style={[s.toast, !wide && { bottom: 100 }]}
        >
          <View style={s.toastIcon}>
            <Icon name="check" color={C.accent} size={17} />
          </View>
          <Text style={s.toastText}>{toast}</Text>
        </View>
      )}
      {renderModal()}
    </View>
  );
}

const s = StyleSheet.create({
  app: { flex: 1, backgroundColor: C.bg },
  loading: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    minHeight: 200,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  button: {
    minHeight: 54,
    paddingHorizontal: 20,
    borderRadius: 27,
    backgroundColor: C.accent,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 9,
  },
  buttonSecondary: {
    backgroundColor: C.pale,
  },
  buttonSmall: {
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: 12,
    marginBottom: 10,
  },
  buttonText: {
    flexShrink: 1,
    textAlign: "center",
    lineHeight: 23,
    fontSize: 16,
    fontWeight: "700",
    color: "#fff",
    letterSpacing: 0.15,
  },
  avatar: {
    backgroundColor: C.pale,
    justifyContent: "center",
    alignItems: "center",
  },
  caption: { color: C.sub, fontSize: 11, lineHeight: 17 },
  tiny: { color: C.sub, fontSize: 12, lineHeight: 15 },
  fieldLabel: { fontSize: 15, fontWeight: "700", color: C.text },
  formHelp: {
    fontSize: 14,
    color: C.sub,
    lineHeight: 22,
    marginTop: 9,
    marginBottom: 16,
  },
  input: {
    minHeight: 49,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.bg,
    borderRadius: 9,
    paddingHorizontal: 15,
    paddingVertical: 12,
    color: C.text,
    fontSize: 16,
    marginTop: 10,
  },
  empty: {
    flex: 1,
    padding: 35,
    paddingVertical: 55,
    justifyContent: "center",
    alignItems: "center",
  },
  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 22,
    backgroundColor: C.pale,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 17,
    color: C.text,
    fontWeight: "700",
    marginBottom: 12,
  },
  emptyText: {
    color: C.sub,
    fontSize: 12,
    lineHeight: 22,
    textAlign: "center",
    maxWidth: 350,
  },
  loginScroll: {
    flexGrow: 1,
    justifyContent: "center",
    backgroundColor: "#fff",
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 18,
  },
  loginScrollWide: { padding: 38, backgroundColor: C.bg },
  loginTop: {
    width: "100%",
    alignSelf: "center",
    alignItems: "center",
    marginBottom: 16,
  },
  loginTopWide: { maxWidth: 1000, alignItems: "flex-start", marginBottom: 25 },
  loginLayout: {
    width: "100%",
    maxWidth: 450,
    alignSelf: "center",
    backgroundColor: "#fff",
  },
  loginLayoutWide: {
    maxWidth: 1000,
    flexDirection: "row",
    borderRadius: 28,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: C.line,
  },
  loginHero: {
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 28,
  },
  loginHeroWide: {
    flex: 1,
    backgroundColor: C.pale,
    padding: 30,
    paddingBottom: 60,
  },
  art: {
    width: "100%",
    maxWidth: 320,
    aspectRatio: 360 / 204,
    marginBottom: 18,
  },
  artWide: { maxWidth: 440, marginBottom: 22 },
  heroTitle: {
    fontSize: 25,
    lineHeight: 39,
    fontWeight: "800",
    color: C.text,
    letterSpacing: -0.5,
    textAlign: "center",
  },
  heroTitleWide: { fontSize: 30, lineHeight: 43 },
  heroBody: {
    maxWidth: 355,
    fontSize: 14,
    lineHeight: 23,
    color: C.sub,
    marginTop: 9,
    textAlign: "center",
  },
  loginPanel: { justifyContent: "center" },
  loginPanelWide: { flex: 1, padding: 39 },
  loginTitle: {
    fontSize: 23,
    lineHeight: 34,
    fontWeight: "800",
    color: C.text,
    marginBottom: 18,
  },
  loginDescription: {
    fontSize: 13,
    lineHeight: 21,
    color: C.sub,
    marginTop: 10,
    textAlign: "center",
  },
  loginDivider: { height: 1, backgroundColor: C.line, marginVertical: 22 },
  inlineAction: {
    flexDirection: "row",
    gap: 4,
    justifyContent: "center",
    alignItems: "center",
    minHeight: 46,
  },
  inlineActionLabel: { color: C.sub, fontSize: 13, lineHeight: 20 },
  identity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    marginBottom: 20,
    padding: 15,
    borderRadius: 16,
    backgroundColor: C.bg,
  },
  pushSettings: { flexDirection: "row", alignItems: "center", gap: 9 },
  manageButtons: { gap: 10, marginBottom: 11 },
  destructiveAction: {
    minHeight: 49,
    flexDirection: "row",
    gap: 9,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  destructiveText: { color: C.red, fontSize: 15, fontWeight: "700" },
  warningDot: {
    position: "absolute",
    right: -1,
    bottom: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#fff",
    backgroundColor: "#eb8a39",
  },
  demoArea: {
    backgroundColor: C.bg,
    borderRadius: 18,
    padding: 12,
    marginTop: 19,
  },
  demoLabel: {
    color: C.accent,
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 8,
  },
  demoUser: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  demoName: { color: C.text, fontSize: 12, fontWeight: "700" },
  demoRole: { color: C.sub, fontSize: 11, marginTop: 4 },
  appHeader: {
    backgroundColor: "#fff",
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  profile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 44,
    minHeight: 44,
    justifyContent: "flex-end",
  },
  profileName: { color: C.text, fontSize: 11, fontWeight: "700" },
  profileRole: { color: C.sub, fontSize: 11, marginTop: 4 },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
  },
  mainWrapper: {
    flex: 1,
    width: "100%",
    maxWidth: 1440,
    alignSelf: "center",
    minHeight: 0,
  },
  workspace: {
    flex: 1,
    minHeight: 0,
    backgroundColor: "#fff",
    flexDirection: "row",
  },
  workspaceWide: {
    minHeight: 480,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 14,
    overflow: "hidden",
  },
  navRail: {
    width: 84,
    borderRightWidth: 1,
    borderRightColor: C.line,
    padding: 10,
    paddingTop: 22,
    alignItems: "center",
  },
  railItem: {
    width: 63,
    borderRadius: 11,
    minHeight: 67,
    marginBottom: 12,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  railItemActive: { backgroundColor: C.pale },
  railLabel: { fontSize: 11, color: C.sub, fontWeight: "600" },
  listPane: { borderRightColor: C.line, backgroundColor: "#fff", minHeight: 0 },
  listHead: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20 },
  listTitle: {
    fontSize: 26,
    lineHeight: 37,
    fontWeight: "800",
    color: C.text,
    letterSpacing: -0.6,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: C.bg,
    borderRadius: 8,
    minHeight: 44,
    paddingHorizontal: 11,
    marginTop: 15,
  },
  searchInput: { flex: 1, fontSize: 16, color: C.text, paddingVertical: 10 },
  listSection: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 10,
    marginBottom: 13,
    marginTop: 6,
  },
  listSectionText: { color: C.sub, fontSize: 12, fontWeight: "600" },
  detailPane: { flex: 1, minWidth: 0, backgroundColor: "#fff" },
  infoBox: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
    backgroundColor: C.pale,
    borderRadius: 9,
    padding: 14,
  },
  infoText: { color: C.accent, fontSize: 11, lineHeight: 20, flex: 1 },
  addButton: {
    backgroundColor: C.accent,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  groupAvatar: {
    backgroundColor: colors.seaGlass,
    borderRadius: 18,
    borderBottomLeftRadius: 5,
    width: 43,
    height: 43,
    alignItems: "center",
    justifyContent: "center",
  },
  groupItem: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    gap: 11,
    borderRadius: 10,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: "transparent",
  },
  groupItemActive: { backgroundColor: C.pale, borderColor: C.line },
  groupItemTitle: {
    fontSize: 16,
    marginBottom: 4,
    color: C.text,
    fontWeight: "700",
    lineHeight: 19,
  },
  groupItemPreview: { fontSize: 14, color: C.sub, lineHeight: 21 },
  unread: {
    minWidth: 21,
    paddingHorizontal: 4,
    minHeight: 21,
    backgroundColor: C.accent,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadText: { color: "#fff", fontSize: 11, fontWeight: "700" },
  chatHeader: {
    minHeight: 65,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
    paddingHorizontal: 28,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  chatTitle: {
    color: C.text,
    fontSize: 17,
    fontWeight: "700",
    marginBottom: 6,
  },
  messageContent: { paddingHorizontal: 16, paddingBottom: 18 },
  chatIntro: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 17,
  },
  chatIntroText: { fontSize: 11, color: C.sub },
  chatDate: { alignItems: "center", marginVertical: 14 },
  chatDateText: {
    color: C.sub,
    fontSize: 11,
    backgroundColor: C.bg,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  messageRow: {
    flexDirection: "row",
    gap: 9,
    alignItems: "flex-start",
    marginTop: 20,
  },
  messageAuthor: {
    color: C.sub,
    fontSize: 12,
    marginBottom: 7,
    marginLeft: 2,
  },
  messageBubble: {
    backgroundColor: C.bg,
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderRadius: 19,
    borderTopLeftRadius: 4,
  },
  messageBubbleMine: {
    backgroundColor: C.accent,
    borderTopLeftRadius: 19,
    borderTopRightRadius: 4,
  },
  messageText: { color: C.text, fontSize: 16, lineHeight: 24 },
  messageTime: {
    color: C.sub,
    fontSize: 11,
    marginTop: 6,
    marginHorizontal: 3,
  },
  composer: {
    marginVertical: 9,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 11,
    marginHorizontal: 14,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 23,
    padding: 6,
    backgroundColor: C.bg,
  },
  composerInput: {
    flex: 1,
    minHeight: 37,
    maxHeight: 130,
    paddingHorizontal: 7,
    paddingTop: 10,
    paddingBottom: 9,
    fontSize: 16,
    lineHeight: 23,
    color: C.text,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  backBar: {
    minHeight: 48,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  backText: { color: C.accent, fontSize: 12, fontWeight: "600" },
  bottomTabs: {
    backgroundColor: "#fff",
    flexDirection: "row",
    paddingTop: 7,
    paddingBottom: 10,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  bottomTab: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 3,
  },
  tabIcon: {
    width: 62,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
  },
  tabIconActive: { backgroundColor: C.pale },
  bottomTabText: { color: C.sub, fontSize: 12, fontWeight: "600" },
  bottomTabDot: {
    width: 8,
    height: 8,
    borderRadius: 5,
    backgroundColor: colors.coral,
    position: "absolute",
    right: -4,
    top: 0,
  },
  memberRow: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  memberName: {
    color: C.text,
    fontSize: 16,
    fontWeight: "600",
    marginBottom: 4,
  },
  checkbox: {
    width: 21,
    height: 21,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxChecked: { borderColor: C.accent, backgroundColor: C.accent },
  confirmCode: {
    backgroundColor: C.pale,
    borderRadius: 10,
    padding: 20,
    alignItems: "center",
    marginVertical: 10,
  },
  confirmCodeText: {
    color: C.accent,
    fontSize: 30,
    fontWeight: "700",
    letterSpacing: 6,
  },
  errorInline: {
    color: C.red,
    backgroundColor: C.redPale,
    fontSize: 12,
    lineHeight: 20,
    padding: 13,
    borderRadius: 8,
    marginTop: 18,
  },
  errorBanner: {
    backgroundColor: C.redPale,
    borderWidth: 1,
    borderColor: "#f2daca",
    padding: 13,
    borderRadius: 10,
    marginBottom: 15,
    flexDirection: "row",
    gap: 9,
    alignItems: "center",
  },
  errorBannerText: { color: C.red, fontSize: 12, lineHeight: 20, flex: 1 },
  toast: {
    position: "absolute",
    bottom: 34,
    alignSelf: "center",
    backgroundColor: C.accentDark,
    paddingVertical: 14,
    paddingHorizontal: 19,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    maxWidth: "90%",
    boxShadow: "0px 8px 30px rgba(16,74,70,.2)",
  },
  toastIcon: {
    width: 25,
    height: 25,
    borderRadius: 14,
    backgroundColor: C.pale,
    alignItems: "center",
    justifyContent: "center",
  },
  toastText: { color: "#fff", fontSize: 12, flexShrink: 1, lineHeight: 20 },
  listScroll: { paddingHorizontal: 13, paddingBottom: 18 },
});
