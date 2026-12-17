import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import styles from "../admin.module.css";
import { audienceQuery, noticesQuery, type Notice } from "../api";
import { Icon } from "../icons";
import { ADMIN_ALERTS } from "../paths";
import { hasAdminSession, queryClient } from "../query-client";
import {
  CreateNoticeButton,
  EmptyState,
  ErrorPanel,
  formatDate,
  kinds,
  noticePath,
  PageHeading,
  readership,
  StatusChip,
} from "../ui";

export async function clientLoader() {
  if (await hasAdminSession()) {
    await Promise.allSettled([
      queryClient.ensureQueryData(noticesQuery),
      queryClient.ensureQueryData(audienceQuery),
    ]);
  }
  return null;
}

const isOpenIncident = (notice: Notice) =>
  notice.kind === "incident" && notice.status !== "resolved";

function RecentNotice({ notice }: { notice: Notice }) {
  const summary = readership(notice);
  const kind = kinds[notice.kind] ?? kinds.update;
  const resolved = notice.kind === "incident" && notice.status === "resolved";
  return (
    <Link
      className={`notice-row ${styles.noticeLink}`}
      to={noticePath(notice.id)}
    >
      <span
        className={`notice-icon notice-icon-${resolved ? "resolved" : notice.kind}`}
      >
        <Icon name={resolved ? "check" : kind.icon} />
      </span>
      <span className="notice-summary">
        <strong>{notice.title}</strong>
        <span className="notice-summary-meta">
          <span>{resolved ? "復旧済み" : kind.label}</span>
          <span>{formatDate(notice.updatedAt || notice.createdAt)}</span>
        </span>
      </span>
      <span className="notice-response">
        {summary ? (
          <>
            {summary.count.toLocaleString("ja-JP")}
            <small> / {summary.total.toLocaleString("ja-JP")}</small>
          </>
        ) : (
          "—"
        )}
        <span>閲覧</span>
        <span className="response-inline">
          <i style={{ width: `${summary?.percent || 0}%` }} />
        </span>
      </span>
      <span className="arrow" aria-hidden="true">
        ›
      </span>
    </Link>
  );
}

export default function Home() {
  const notices = useQuery({ ...noticesQuery, refetchInterval: 30000 });
  const users = useQuery(audienceQuery);
  const alerts = notices.data ?? [];
  const summary = readership(alerts[0]);
  const openIncidents = alerts.filter(isOpenIncident);
  return (
    <>
      <PageHeading
        title="IT部門の発信管理"
        subtitle="対応中の障害と、社員の閲覧状況を確認できます。"
      >
        <CreateNoticeButton />
      </PageHeading>
      <ErrorPanel
        error={notices.error ?? users.error}
        retry={() => {
          void notices.refetch();
          void users.refetch();
        }}
      />
      <div className="stat-grid">
        <div className={`stat${openIncidents.length ? " stat-incident" : ""}`}>
          <div className="stat-icon">
            <Icon
              name={
                openIncidents.length || !notices.data ? "activity" : "check"
              }
            />
          </div>
          <p className="stat-label">対応中の障害</p>
          <p className="stat-value">
            {notices.data ? openIncidents.length : "—"}
            <span>件</span>
          </p>
          <p className="stat-caption">
            {openIncidents.length
              ? "初報と続報を確認できます"
              : notices.data && "対応中の障害はありません"}
          </p>
        </div>
        <div className="stat">
          <div className="stat-icon">
            <Icon name="people" />
          </div>
          <p className="stat-label">利用可能な社員</p>
          <p className="stat-value">
            {users.data?.toLocaleString("ja-JP") ?? "—"}
            <span>人</span>
          </p>
          <p className="stat-caption">お知らせの公開対象</p>
        </div>
        <div className="stat stat-accent">
          {summary && (
            <svg
              viewBox="0 0 84 84"
              className="read-ring"
              role="img"
              aria-label={`閲覧率 ${summary.percent}%`}
            >
              <circle
                cx="42"
                cy="42"
                r="36"
                fill="none"
                stroke="currentColor"
                strokeWidth={6}
                opacity={0.2}
              />
              <circle
                cx="42"
                cy="42"
                r="36"
                fill="none"
                stroke="currentColor"
                strokeWidth={6}
                strokeLinecap="round"
                transform="rotate(-90 42 42)"
                pathLength="100"
                strokeDasharray={`${summary.percent} 100`}
              />
              <text
                x="42"
                y="47"
                textAnchor="middle"
                fill="currentColor"
                fontSize={15}
                fontWeight={650}
              >
                {summary.percent}%
              </text>
            </svg>
          )}
          <p className="stat-label">最新の発信を閲覧</p>
          <p className="stat-value">
            {summary?.count.toLocaleString("ja-JP") ?? "—"}
            {summary && (
              <span>/ {summary.total.toLocaleString("ja-JP")} 人</span>
            )}
          </p>
          <p className="stat-caption">
            {summary
              ? `未読 ${summary.unread.toLocaleString("ja-JP")} 人`
              : "公開後に閲覧数を確認できます"}
          </p>
        </div>
      </div>
      <div className="overview-grid">
        <section className="panel overview-list">
          <div className="panel-heading">
            <div>
              <h2>最近の発信</h2>
              <p>障害情報、ITのお知らせ、新機能の案内</p>
            </div>
            <Link className="text-button" to={ADMIN_ALERTS}>
              すべて見る →
            </Link>
          </div>
          {notices.isPending && (
            <p className="small-empty" role="status">
              お知らせを取得しています…
            </p>
          )}
          {alerts.slice(0, 6).map((notice) => (
            <RecentNotice key={notice.id} notice={notice} />
          ))}
          {notices.data && !alerts.length && (
            <EmptyState
              icon="bell"
              title="まだお知らせはありません"
              description="全社員に知らせたい内容を公開できます。"
            >
              <CreateNoticeButton />
            </EmptyState>
          )}
        </section>
        <section className="panel incident-panel">
          <div className="panel-heading">
            <div>
              <h2>対応中の障害</h2>
              <p>現在の状態と次回更新の目安</p>
            </div>
            <Icon name="activity" />
          </div>
          {openIncidents.map((notice) => (
            <Link
              className={`active-incident-row ${styles.incidentLink}`}
              to={noticePath(notice.id)}
              key={notice.id}
            >
              <span className="active-incident-row-top">
                <StatusChip status={notice.status} />
                <span aria-hidden="true">›</span>
              </span>
              <strong>{notice.title}</strong>
              <span className="muted">
                {notice.nextUpdateAt
                  ? `次回更新の目安 ${formatDate(notice.nextUpdateAt)}`
                  : `最終更新 ${formatDate(notice.updatedAt || notice.createdAt)}`}
              </span>
            </Link>
          ))}
          {notices.data && !openIncidents.length && (
            <p className="incident-panel-empty">
              <Icon name="check" />
              対応中の障害はありません。
            </p>
          )}
        </section>
      </div>
    </>
  );
}
