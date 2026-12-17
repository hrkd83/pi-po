import { piPoLogo, piPoMark } from "@pocket/design-tokens";
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { IncidentStatus, Notice, NoticeKind, NoticeStatus } from "./api";
import { errorMessage } from "./api";
import { ADMIN_ALERTS, ADMIN_HOME } from "./paths";
import { Icon, type IconName } from "./icons";
import { useAdminStore } from "./store";

export const kinds = {
  update: { label: "ITからのお知らせ", tone: "brand", icon: "bell" },
  incident: { label: "障害情報", tone: "amber", icon: "activity" },
  feature: { label: "新機能・使い方", tone: "feature", icon: "spark" },
} satisfies Record<NoticeKind, { label: string; tone: string; icon: IconName }>;

export const statuses = {
  investigating: { label: "調査中", tone: "amber" },
  identified: { label: "原因特定", tone: "amber" },
  monitoring: { label: "経過観察", tone: "brand" },
  resolved: { label: "復旧済み", tone: "teal" },
} satisfies Record<IncidentStatus, { label: string; tone: string }>;

export function formatDate(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  const format = new Intl.DateTimeFormat("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return format.format(new Date(value));
}

export function readership(notice?: Notice, status?: NoticeStatus) {
  if (!notice) return null;
  const count =
    status?.alert.readCount ??
    notice.readCount ??
    status?.recipients.filter((item) => item.readAt).length;
  const total =
    status?.alert.recipientCount ??
    notice.recipientCount ??
    status?.recipients.length;
  if (count === undefined || total === undefined) return null;
  const unread =
    status?.alert.unreadCount ?? notice.unreadCount ?? total - count;
  return {
    count,
    total,
    unread,
    percent: total ? Math.round((count / total) * 100) : 0,
  };
}

export const noticePath = (id: string) =>
  `${ADMIN_ALERTS}/${encodeURIComponent(id)}`;

export function Brand() {
  return (
    <Link className="brand" to={ADMIN_HOME} aria-label="pi-po 発信管理ホーム">
      <img src={piPoLogo} alt="pi-po（ピーポ）" width={126} height={36} />
      <small>発信管理</small>
    </Link>
  );
}

export function Avatar({
  person,
  index = 0,
}: {
  person: { name: string };
  index?: number;
}) {
  const variant = ["", "avatar-teal", "avatar-purple", "avatar-amber"][
    index % 4
  ];
  return (
    <span className={`avatar ${variant}`} aria-hidden="true">
      {Array.from(person.name || "P")[0]}
    </span>
  );
}

export function roleLabel(user: { role: string }) {
  return user.role === "admin" ? "IT発信担当" : "社員";
}

export function StatusChip({ status }: { status?: IncidentStatus | null }) {
  const item = status && statuses[status];
  return item ? (
    <span className={`chip chip-${item.tone}`}>{item.label}</span>
  ) : null;
}

export function KindChip({ kind }: { kind: NoticeKind }) {
  const item = kinds[kind] ?? kinds.update;
  return (
    <span className={`chip chip-${item.tone}`}>
      <Icon name={item.icon} />
      {item.label}
    </span>
  );
}

export function PageHeading({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {children && <div className="heading-actions">{children}</div>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  children,
}: {
  icon: IconName;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name={icon} />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {children}
    </div>
  );
}

export function CreateNoticeButton() {
  const setDialog = useAdminStore((state) => state.setDialog);
  return (
    <button
      type="button"
      className="button button-primary"
      onClick={() => setDialog({ kind: "compose" })}
    >
      <Icon name="plus" />
      お知らせを作成
    </button>
  );
}

export function RefreshButton({
  pending,
  refresh,
}: {
  pending: boolean;
  refresh: () => void;
}) {
  return (
    <button
      type="button"
      className="button button-secondary"
      disabled={pending}
      aria-label="更新"
      onClick={refresh}
    >
      <Icon name="refresh" />
      <span className="refresh-label">更新</span>
    </button>
  );
}

export function ErrorPanel({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  if (!error) return null;
  return (
    <div className="error-panel" role="alert">
      <span>{errorMessage(error)}</span>
      {retry && (
        <button type="button" className="text-button" onClick={retry}>
          再試行
        </button>
      )}
    </div>
  );
}

export function InitialLoading() {
  return (
    <div className="initial-loading" role="status">
      <img
        className="loading-mark"
        src={piPoMark}
        width={32}
        height={32}
        alt=""
      />
      pi-poを開いています
    </div>
  );
}

export function ToastRegion() {
  const toasts = useAdminStore((state) => state.toasts);
  return (
    <div
      id="toast-region"
      className="toast-region"
      aria-live="polite"
      aria-atomic="true"
    >
      {toasts.map((item) => (
        <div className={`toast ${item.error ? "error" : ""}`} key={item.id}>
          <Icon name={item.error ? "info" : "check"} />
          <span>{item.message}</span>
        </div>
      ))}
    </div>
  );
}
