import { piPoLogo } from "@pocket/design-tokens";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import {
  audienceQuery,
  noticeStatusQuery,
  type IncidentStatus,
  type NoticeKind,
  type Recipient,
} from "./api";
import { Icon } from "./icons";
import { ErrorPanel, formatDate, KindChip, StatusChip } from "./ui";

export function publicationMessage(
  subject: string,
  state: Recipient["notificationStatus"],
) {
  const published = `${subject}を公開しました。`;
  switch (state) {
    case "not_configured":
      return published + "Push配信は未設定です。";
    case "no_destination":
      return published + "Pushを受け取れる端末がありません。";
    case "queued":
      return published + "Pushの送信を受け付けました。";
    case "failed":
      return published + "Pushの送信に失敗しました。";
    default:
      return published;
  }
}

interface PreviewProps {
  kind: NoticeKind;
  title: string;
  body: string;
  status?: IncidentStatus | null;
  impact?: string;
  workaround?: string;
  nextUpdateAt?: string | null;
  updateId?: string;
  pending: boolean;
  error?: string;
  edit: () => void;
  publish: () => void;
}

export function PublicationPreview({
  kind,
  title,
  body,
  status,
  impact,
  workaround,
  nextUpdateAt,
  updateId,
  pending,
  error,
  edit,
  publish,
}: PreviewProps) {
  // Fetch the audience again when opening the preview. Follow-ups belong to
  // the original audience and exclude accounts that cannot use pi-po now.
  const audience = useQuery({ ...audienceQuery, enabled: !updateId });
  const recipients = useQuery({
    ...noticeStatusQuery(updateId ?? ""),
    enabled: Boolean(updateId),
    select: ({ recipients }) =>
      recipients.filter((person) => person.active).length,
  });
  const target = updateId ? recipients : audience;
  const checking = target.isFetching || target.isPending;
  const count = target.data;
  const canPublish = !!count && !checking && !target.error && !pending;
  const preview = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const area = preview.current;
    area?.closest("dialog")?.scrollTo(0, 0);
    area?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <div
        className="preview"
        ref={preview}
        tabIndex={-1}
        role="region"
        aria-label="公開内容の確認"
      >
        <div className="audience-summary">
          <Icon name="people" />
          <div>
            <span>公開対象</span>
            <strong>
              {updateId
                ? "初報の対象者のうち現在利用できる社員"
                : "pi-poを利用できる全社員"}
            </strong>
          </div>
          <strong className="audience-count" role="status">
            {target.isPaused
              ? "接続待ち"
              : checking
                ? "確認中…"
                : target.error || count == null
                  ? "—"
                  : `${count.toLocaleString("ja-JP")}人`}
          </strong>
        </div>
        {target.error && (
          <ErrorPanel
            error={target.error}
            retry={() => void target.refetch()}
          />
        )}
        {count === 0 && !checking && (
          <p className="form-error" role="alert">
            公開できる社員がいません。社員の利用状態をご確認ください。
          </p>
        )}
        <article className="publication-preview">
          <header className="preview-source">
            <img src={piPoLogo} width={91} height={26} alt="pi-po" />
            <span>社員向けプレビュー</span>
          </header>
          <div className="notice-chips">
            <KindChip kind={kind} />
            {status && <StatusChip status={status} />}
            {updateId && <span className="muted small">続報</span>}
          </div>
          <h3>{title}</h3>
          <p className="preview-body">{body}</p>
          {(impact || workaround || nextUpdateAt) && (
            <dl className="incident-facts">
              {impact && (
                <div>
                  <dt>業務への影響</dt>
                  <dd>{impact}</dd>
                </div>
              )}
              {workaround && (
                <div>
                  <dt>利用できる代替手段</dt>
                  <dd>{workaround}</dd>
                </div>
              )}
              {nextUpdateAt && (
                <div>
                  <dt>次回更新の目安</dt>
                  <dd>{formatDate(nextUpdateAt)}</dd>
                </div>
              )}
            </dl>
          )}
        </article>
        <p className="publication-audience">
          <Icon name="info" />
          <span>
            {updateId && "公開すると、最新版は再び未読になります。"}
            人数は確認時点の目安です。公開時の社員の利用状態に応じて対象が決まります。
          </span>
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="dialog-footer">
        <button
          type="button"
          className="button button-secondary"
          disabled={pending}
          onClick={edit}
        >
          編集に戻る
        </button>
        <button
          type="button"
          className="button button-primary"
          id={updateId ? "publish-update-button" : "publish-button"}
          disabled={!canPublish}
          onClick={() => {
            if (canPublish) publish();
          }}
        >
          <Icon name="send" />
          {pending
            ? "公開しています…"
            : updateId
              ? "続報を公開する"
              : "全社員に公開する"}
        </button>
      </div>
    </>
  );
}
