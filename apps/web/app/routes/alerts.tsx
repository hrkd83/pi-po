import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import styles from "../admin.module.css";
import {
  api,
  errorMessage,
  noticesQuery,
  noticeStatusQuery,
  responseData,
  type Notice,
  type NoticePublication,
  type Recipient,
} from "../api";
import { Icon } from "../icons";
import { hasAdminSession, queryClient } from "../query-client";
import { toast, useAdminStore } from "../store";
import {
  Avatar,
  CreateNoticeButton,
  EmptyState,
  ErrorPanel,
  formatDate,
  KindChip,
  noticePath,
  PageHeading,
  readership,
  RefreshButton,
  StatusChip,
} from "../ui";
import type { Route } from "./+types/alerts";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  if (await hasAdminSession()) {
    try {
      const { alerts } = await queryClient.ensureQueryData(noticesQuery);
      if (params.id && alerts.some((notice) => notice.id === params.id)) {
        await queryClient.ensureQueryData(noticeStatusQuery(params.id));
      }
    } catch {
      // The screen displays errors and offers retry through the same queries.
    }
  }
  return null;
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  try {
    const body = (await request.json()) as NoticePublication;
    const { alert, notificationStatus } = responseData(
      await api.POST("/api/alerts", { body }),
    );
    await queryClient.invalidateQueries({ queryKey: noticesQuery.queryKey });
    return { noticeId: alert.id, notificationStatus };
  } catch (error) {
    return { error: errorMessage(error) };
  }
}

const deliveryLabels = {
  queued: "送信待ち",
  sent: "APNs受付済み",
  failed: "送信失敗",
  no_destination: "通知先なし",
  not_configured: "Push配信未設定",
  cancelled: "送信停止",
} satisfies Record<Recipient["notificationStatus"], string>;

function DeliverySummary({ recipients }: { recipients: Recipient[] }) {
  const counts = new Map<Recipient["notificationStatus"], number>();
  for (const { notificationStatus } of recipients) {
    counts.set(notificationStatus, (counts.get(notificationStatus) ?? 0) + 1);
  }
  const states = Object.keys(
    deliveryLabels,
  ) as Recipient["notificationStatus"][];
  return (
    <div className="delivery-summary">
      <p>直近のPush配信</p>
      <ul>
        {states
          .filter((state) => counts.has(state))
          .map((state) => (
            <li key={state} className={`delivery-label ${state}`}>
              {deliveryLabels[state]} <strong>{counts.get(state)}人</strong>
            </li>
          ))}
      </ul>
      {counts.has("sent") && (
        <p className="small muted">
          APNs受付済みはAppleが通知を受け付けた状態です。端末への到着やアプリでの閲覧は含みません。
        </p>
      )}
    </div>
  );
}

function RecipientRow({
  recipient,
  index,
}: {
  recipient: Recipient;
  index: number;
}) {
  const delivery = recipient.notificationStatus;
  return (
    <tr>
      <td>
        <div className="person-cell">
          <Avatar person={recipient} index={index} />
          <span>
            {recipient.name}
            {recipient.active === false && (
              <>
                {" "}
                <small className="muted">利用停止中</small>
              </>
            )}
          </span>
        </div>
      </td>
      <td>
        {recipient.readAt ? (
          <>
            <span className="read-pill">
              <Icon name="check" />
              閲覧済み
            </span>
            <span className="read-time">{formatDate(recipient.readAt)}</span>
          </>
        ) : (
          <span className="unread">未読</span>
        )}
      </td>
      <td className="delivery-column">
        <span className={`delivery-label ${delivery}`}>
          {deliveryLabels[delivery] ?? "未送信"}
        </span>
      </td>
    </tr>
  );
}

function IncidentDetail({ notice }: { notice: Notice }) {
  const setDialog = useAdminStore((state) => state.setDialog);
  const updates = [...(notice.updates || [])].reverse();
  const facts = [
    [updates.length ? "初報時の業務への影響" : "業務への影響", notice.impact],
    [
      updates.length ? "初報時の代替手段" : "利用できる代替手段",
      notice.workaround,
    ],
    ["次回更新の目安", notice.nextUpdateAt && formatDate(notice.nextUpdateAt)],
  ].filter(([, value]) => Boolean(value));

  return (
    <>
      {facts.length > 0 && (
        <dl className="incident-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <section className="incident-history">
        <div className="response-top">
          <h3>障害の経過</h3>
          <button
            type="button"
            className="button button-soft button-small"
            onClick={() => setDialog({ kind: "update", notice })}
          >
            <Icon name="plus" />
            続報を追加
          </button>
        </div>
        <ol className="incident-timeline">
          {updates.map((update) => (
            <li key={update.id}>
              <div className="timeline-heading">
                <span>{formatDate(update.createdAt)}</span>
                <StatusChip status={update.status} />
                <span className="muted">{update.author}</span>
              </div>
              <p>{update.body}</p>
            </li>
          ))}
          <li>
            <div className="timeline-heading">
              <span>{formatDate(notice.createdAt)}</span>
              <strong>初報</strong>
            </div>
            <p>{notice.body}</p>
          </li>
        </ol>
      </section>
    </>
  );
}

function NoticeDetail({
  notice,
  status,
}: {
  notice: Notice;
  status: ReturnType<typeof useNoticeStatus>;
}) {
  const client = useQueryClient();
  const current = status.data?.alert ?? notice;
  const summary = readership(current, status.data);
  const recipients = status.data?.recipients ?? [];
  const unread = recipients.filter(
    (recipient) => recipient.active && !recipient.readAt,
  ).length;
  const [reviewing, setReviewing] = useState(false);
  const reminder = useMutation({
    mutationFn: async () =>
      responseData(
        await api.POST("/api/alerts/{id}/remind", {
          params: { path: { id: notice.id } },
          body: { basis: "read" },
        }),
      ),
    onSuccess: async (result) => {
      setReviewing(false);
      if (!result.targetCount) {
        toast("現在、再通知の対象者はいません。");
      } else if (result.notificationStatus === "not_configured") {
        toast(
          `再通知の対象は ${result.targetCount ?? result.notConfigured ?? 0} 人です。Push配信が未設定のため、通知は送信されていません。`,
          true,
        );
      } else if (result.notificationStatus === "no_destination") {
        toast("未読の社員にPushを受け取れる端末がありません。", true);
      } else {
        const missing = result.noDestination
          ? `通知先なし ${result.noDestination} 人。`
          : "";
        toast(`${result.queued} 人への再通知を受け付けました。${missing}`);
      }
      await client.invalidateQueries({
        queryKey: noticeStatusQuery(notice.id).queryKey,
      });
    },
    onError: (error) => toast(errorMessage(error), true),
  });

  return (
    <>
      <div className="alert-detail-head">
        <div className="notice-chips">
          <KindChip kind={current.kind} />
          {current.kind === "incident" && (
            <StatusChip status={current.status} />
          )}
        </div>
        <span className="muted small">{current.author}</span>
      </div>
      <h2>{current.title}</h2>
      <div className="alert-meta">
        <span>公開 {formatDate(current.createdAt)}</span>
        {current.updatedAt && current.updatedAt !== current.createdAt && (
          <span>最終更新 {formatDate(current.updatedAt)}</span>
        )}
      </div>
      {current.kind === "incident" ? (
        <IncidentDetail notice={current} />
      ) : (
        <p className="alert-body">{current.body}</p>
      )}
      <section className="response-section">
        <div className="response-top">
          <div>
            <h3>社員の閲覧状況</h3>
            <p>
              {summary
                ? `閲覧済み ${summary.count} 人 · 未読 ${summary.unread} 人`
                : status.error
                  ? "閲覧状況を取得できませんでした"
                  : "閲覧状況を読み込んでいます"}
            </p>
          </div>
          <button
            type="button"
            className="button button-soft button-small"
            disabled={reminder.isPending || !unread || !!status.error}
            aria-expanded={reviewing}
            onClick={() => setReviewing(!reviewing)}
          >
            <Icon name="send" />
            未読の社員に再通知
          </button>
        </div>
        {reviewing && (
          <div className="reminder-check">
            <p role="status">
              再通知の対象は最新の内容を開いていない利用可能な社員（現在{" "}
              {unread} 人）です。送信時に未読の社員だけに通知します。
            </p>
            <div>
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => setReviewing(false)}
                disabled={reminder.isPending}
              >
                キャンセル
              </button>
              <button
                type="button"
                className="button button-primary button-small"
                disabled={reminder.isPending || !unread || !!status.error}
                onClick={() => reminder.mutate()}
              >
                {reminder.isPending ? "処理中…" : "再通知する"}
              </button>
            </div>
          </div>
        )}
        {summary && (
          <div className="response-progress">
            <div
              className="progress-track"
              role="progressbar"
              aria-label="閲覧率"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={summary.percent}
            >
              <i style={{ width: `${summary.percent}%` }} />
            </div>
            <span>
              {summary.count} / {summary.total} 人
            </span>
          </div>
        )}
        {!!recipients.length && <DeliverySummary recipients={recipients} />}
        <ErrorPanel error={status.error} retry={() => void status.refetch()} />
        {recipients.length > 0 && (
          <div className="table-scroller">
            <table className="response-table">
              <thead>
                <tr>
                  <th scope="col">社員</th>
                  <th scope="col">閲覧</th>
                  <th scope="col" className="delivery-column">
                    Push配信
                  </th>
                </tr>
              </thead>
              <tbody>
                {recipients.map((recipient, index) => (
                  <RecipientRow
                    key={recipient.userId}
                    recipient={recipient}
                    index={index}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {status.data && !recipients.length && (
          <p className="small-empty">対象社員がいません。</p>
        )}
        {status.isPending && (
          <div className="loading-text" role="status">
            社員ごとの閲覧状況を取得しています…
          </div>
        )}
        {current.kind === "incident" && (
          <p className="response-footnote">
            続報を公開すると、最新の内容が開かれるまで未読になります。
          </p>
        )}
      </section>
    </>
  );
}

function useNoticeStatus(id?: string) {
  return useQuery({
    ...noticeStatusQuery(id ?? ""),
    enabled: Boolean(id),
    refetchInterval: ({ state }) =>
      state.data?.recipients.some(
        (person) => person.notificationStatus === "queued",
      )
        ? 3000
        : 15000,
  });
}

export default function Alerts() {
  const { id } = useParams();
  const query = useQuery({ ...noticesQuery, refetchInterval: 30000 });
  const alerts = query.data ?? [];
  const selection = id ? alerts.find((notice) => notice.id === id) : alerts[0];
  const status = useNoticeStatus(selection?.id);
  const refresh = () => {
    void query.refetch();
    if (selection) void status.refetch();
  };

  return (
    <>
      <PageHeading
        title="お知らせ管理"
        subtitle="公開した内容、障害の続報、社員の閲覧状況を確認します。"
      >
        <RefreshButton
          pending={query.isFetching || status.isFetching}
          refresh={refresh}
        />
        <CreateNoticeButton />
      </PageHeading>
      <ErrorPanel error={query.error} retry={refresh} />
      {query.isPending && (
        <p className="small-empty" role="status">
          お知らせを取得しています…
        </p>
      )}
      {query.data && !alerts.length && (
        <section className="panel">
          <EmptyState
            icon="bell"
            title="まだお知らせはありません"
            description="件名と本文を入力して公開できます。"
          >
            <CreateNoticeButton />
          </EmptyState>
        </section>
      )}
      {alerts.length > 0 && (
        <div className="alerts-layout">
          <section className="panel alerts-list" aria-label="公開履歴">
            <div className="alerts-list-header">
              <span>公開履歴</span>
              <span>{alerts.length} 件</span>
            </div>
            {alerts.map((notice) => {
              const selected = notice.id === selection?.id;
              const summary = readership(
                notice,
                selected ? status.data : undefined,
              );
              return (
                <Link
                  className={`alert-list-item ${styles.detailLink}${selected ? " selected" : ""}`}
                  key={notice.id}
                  to={noticePath(notice.id)}
                  aria-current={selected ? "true" : undefined}
                >
                  <span className="notice-chips">
                    <KindChip kind={notice.kind} />
                    {notice.kind === "incident" && (
                      <StatusChip status={notice.status} />
                    )}
                  </span>
                  <h3>{notice.title}</h3>
                  <p>{formatDate(notice.updatedAt || notice.createdAt)}</p>
                  <div className="alert-list-footer">
                    <span>
                      {summary
                        ? `閲覧 ${summary.count} / ${summary.total} 人`
                        : "内容を表示"}
                    </span>
                    <span aria-hidden="true">→</span>
                  </div>
                </Link>
              );
            })}
          </section>
          <section
            className="panel alert-detail"
            aria-label="お知らせと閲覧状況"
          >
            {selection ? (
              <NoticeDetail
                notice={selection}
                status={status}
                key={selection.id}
              />
            ) : (
              <EmptyState
                icon="bell"
                title="お知らせが見つかりません"
                description="一覧から内容と閲覧状況を確認できます。"
              />
            )}
          </section>
        </div>
      )}
    </>
  );
}
