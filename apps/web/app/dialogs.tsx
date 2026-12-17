import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useFetcher, useNavigate } from "react-router";
import { z } from "zod";
import styles from "./admin.module.css";
import {
  api,
  errorMessage,
  incidentStatuses,
  noticeKinds,
  noticesQuery,
  noticeStatusQuery,
  responseData,
  usersQuery,
  type IncidentUpdate,
  type Notice,
  type NoticePublication,
  type User,
} from "./api";
import { PublicationPreview, publicationMessage } from "./preview";
import { ADMIN_ALERTS } from "./paths";
import { toast, useAdminStore } from "./store";
import type { clientAction as publishNotice } from "./routes/alerts";
import { kinds, noticePath, statuses } from "./ui";

const invalidSchedule = "次回更新の目安は現在より後の日時を指定してください。";
const requiredText = (message: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, message)
    .max(max, `${max}文字以内で入力してください。`);
const composeSchema = z
  .object({
    kind: z.enum(noticeKinds),
    title: requiredText("件名を入力してください。", 160),
    body: requiredText("本文を入力してください。", 10_000),
    status: z.enum(incidentStatuses),
    nextUpdateAt: z.string(),
    impact: z.string().trim().max(1000, "1000文字以内で入力してください。"),
    workaround: z.string().trim().max(1000, "1000文字以内で入力してください。"),
  })
  .refine(
    ({ kind, status, nextUpdateAt }) =>
      kind !== "incident" ||
      status === "resolved" ||
      !nextUpdateAt ||
      isFuture(nextUpdateAt),
    { path: ["nextUpdateAt"], message: invalidSchedule },
  );

function isFuture(value: string) {
  return Date.parse(value) > Date.now();
}

const placeholders = {
  incident: [
    "例：社内Wi-Fiに接続できない事象について",
    "発生している事象と現在の状況を入力してください。",
  ],
  update: [
    "例：社内ポータルのメンテナンスについて",
    "日程や対象サービスなど、社員に伝えたい内容を入力してください。",
  ],
  feature: [
    "例：社内ポータルに検索機能を追加しました",
    "できるようになったことや、利用を始める場所を入力してください。",
  ],
};

const close = () => useAdminStore.getState().setDialog(null);

function Modal({
  id,
  title,
  description,
  children,
  pending,
  small,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
  pending: boolean;
  small?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      id={`${id}-dialog`}
      className={`dialog ${small ? "small-dialog" : "compose-dialog"}`}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) close();
      }}
      onClick={(event) => {
        if (pending || !small || event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom
        )
          close();
      }}
    >
      <div className="dialog-heading">
        <div>
          <h2 id={`${id}-title`}>{title}</h2>
          {description && (
            <p className="small muted" id={`${id}-incident-title`}>
              {description}
            </p>
          )}
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="閉じる"
          disabled={pending}
          onClick={close}
        >
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}

function Footer({
  submit,
  pending,
  danger,
  id,
}: {
  submit: string;
  pending: boolean;
  danger?: boolean;
  id?: string;
}) {
  return (
    <div className="dialog-footer">
      <button
        type="button"
        className="button button-secondary"
        disabled={pending}
        onClick={close}
      >
        キャンセル
      </button>
      <button
        type="submit"
        className={`button ${danger ? "button-danger" : "button-primary"}`}
        disabled={pending}
        id={id}
      >
        {submit}
      </button>
    </div>
  );
}

function FormError({ message, id }: { message?: string; id?: string }) {
  return message ? (
    <span id={id} className={`form-error ${styles.formError}`} role="alert">
      {message}
    </span>
  ) : null;
}

function IncidentOptions() {
  return incidentStatuses.map((status) => (
    <option value={status} key={status}>
      {statuses[status].label}
    </option>
  ));
}

function ComposeDialog() {
  const publish = useFetcher<typeof publishNotice>();
  const [preview, setPreview] = useState<z.output<typeof composeSchema>>();
  const navigate = useNavigate();
  const pending = publish.state !== "idle";
  const form = useForm<
    z.input<typeof composeSchema>,
    unknown,
    z.output<typeof composeSchema>
  >({
    resolver: zodResolver(composeSchema),
    defaultValues: {
      kind: "update",
      title: "",
      body: "",
      status: "investigating",
      nextUpdateAt: "",
      impact: "",
      workaround: "",
    },
  });
  const kind = useWatch({ control: form.control, name: "kind" });
  const status = useWatch({ control: form.control, name: "status" });
  useEffect(() => {
    if (pending || !publish.data?.noticeId) return;
    close();
    toast(publicationMessage("お知らせ", publish.data.notificationStatus));
    void navigate(noticePath(publish.data.noticeId));
  }, [navigate, pending, publish.data]);

  function submit(values: z.output<typeof composeSchema>) {
    const { kind, title, body, status, impact, workaround, nextUpdateAt } =
      values;
    const payload: NoticePublication = {
      kind,
      title,
      body,
      ...(kind === "incident" && {
        status,
        impact: impact || undefined,
        workaround: workaround || undefined,
        nextUpdateAt:
          nextUpdateAt && status !== "resolved"
            ? new Date(nextUpdateAt).toISOString()
            : undefined,
      }),
    };
    void publish.submit(payload, {
      method: "post",
      action: ADMIN_ALERTS,
      encType: "application/json",
    });
  }
  const errors = form.formState.errors;
  const [titleHint, bodyHint] = placeholders[kind];
  return (
    <Modal
      id="compose"
      title={preview ? "公開内容を確認" : "お知らせを作成"}
      pending={pending}
    >
      {preview && (
        <PublicationPreview
          kind={preview.kind}
          title={preview.title}
          body={preview.body}
          status={preview.kind === "incident" ? preview.status : null}
          impact={preview.kind === "incident" ? preview.impact : undefined}
          workaround={
            preview.kind === "incident" ? preview.workaround : undefined
          }
          nextUpdateAt={
            preview.kind === "incident" && preview.status !== "resolved"
              ? preview.nextUpdateAt
              : null
          }
          pending={pending}
          error={publish.data?.error}
          edit={() => {
            setPreview(undefined);
            publish.reset();
            requestAnimationFrame(() => form.setFocus("title"));
          }}
          publish={() => submit(preview)}
        />
      )}
      <form
        id="compose-form"
        hidden={!!preview}
        noValidate
        onSubmit={form.handleSubmit((values) => setPreview(values))}
      >
        <div className="form-fields">
          <label>
            種類
            <select id="compose-kind" {...form.register("kind")}>
              {noticeKinds.map((item) => (
                <option value={item} key={item}>
                  {kinds[item].label}
                </option>
              ))}
            </select>
          </label>
          <label>
            件名<span className="required">必須</span>
            <input
              maxLength={160}
              required
              placeholder={titleHint}
              aria-invalid={Boolean(errors.title)}
              {...form.register("title")}
            />
            <FormError message={errors.title?.message} />
          </label>
          <label>
            本文<span className="required">必須</span>
            <textarea
              rows={4}
              maxLength={10_000}
              required
              placeholder={bodyHint}
              aria-invalid={Boolean(errors.body)}
              {...form.register("body")}
            />
            <FormError message={errors.body?.message} />
          </label>
          <div
            id="compose-incident"
            className="incident-fields"
            hidden={kind !== "incident"}
          >
            <div className="field-row">
              <label>
                障害の状態
                <select {...form.register("status")}>
                  <IncidentOptions />
                </select>
              </label>
              <label>
                次回更新の目安
                <input
                  type="datetime-local"
                  {...form.register("nextUpdateAt")}
                  disabled={status === "resolved"}
                />
                <span className="field-help">お使いの端末の時刻で指定</span>
                <FormError message={errors.nextUpdateAt?.message} />
              </label>
            </div>
            <label>
              業務への影響
              <textarea
                rows={2}
                maxLength={1000}
                placeholder="影響のあるサービスや作業を入力"
                {...form.register("impact")}
              />
            </label>
            <label>
              利用できる代替手段
              <textarea
                rows={2}
                maxLength={1000}
                placeholder="社員が今できることを入力"
                {...form.register("workaround")}
              />
            </label>
          </div>
          <p className="publication-audience">
            pi-poを利用できる全社員に公開します。
          </p>
        </div>
        <Footer submit="公開内容を確認" id="preview-button" pending={pending} />
      </form>
    </Modal>
  );
}

function localTime(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

function UpdateDialog({ notice }: { notice: Notice }) {
  const client = useQueryClient();
  const originalTime = localTime(notice.nextUpdateAt);
  const schema = z
    .object({
      body: requiredText("続報の内容を入力してください。", 10_000),
      status: z.union([z.literal(""), z.enum(incidentStatuses)]),
      nextUpdateAt: z.string(),
    })
    .refine(
      ({ status, nextUpdateAt }) =>
        status === "resolved" ||
        !nextUpdateAt ||
        nextUpdateAt === originalTime ||
        isFuture(nextUpdateAt),
      { path: ["nextUpdateAt"], message: invalidSchedule },
    );
  const form = useForm<
    z.input<typeof schema>,
    unknown,
    z.output<typeof schema>
  >({
    resolver: zodResolver(schema),
    defaultValues: { body: "", status: "", nextUpdateAt: originalTime },
  });
  const status = useWatch({ control: form.control, name: "status" });
  const [preview, setPreview] = useState<z.output<typeof schema>>();
  const publish = useMutation({
    mutationFn: async (values: z.output<typeof schema>) => {
      const { body, status, nextUpdateAt } = values;
      const payload: IncidentUpdate = { body };
      if (status) payload.status = status;
      if (status !== "resolved" && nextUpdateAt !== originalTime) {
        payload.nextUpdateAt = nextUpdateAt
          ? new Date(nextUpdateAt).toISOString()
          : null;
      }
      return responseData(
        await api.POST("/api/alerts/{id}/updates", {
          params: { path: { id: notice.id } },
          body: payload,
        }),
      );
    },
    onSuccess: async ({ notificationStatus }) => {
      close();
      toast(publicationMessage("続報", notificationStatus));
      await Promise.all([
        client.invalidateQueries({ queryKey: noticesQuery.queryKey }),
        client.invalidateQueries({
          queryKey: noticeStatusQuery(notice.id).queryKey,
        }),
      ]);
    },
  });
  const errors = form.formState.errors;
  return (
    <Modal
      id="update"
      title={preview ? "続報の内容を確認" : "障害の続報を追加"}
      description={preview ? undefined : notice.title}
      pending={publish.isPending}
    >
      {preview && (
        <PublicationPreview
          kind="incident"
          updateId={notice.id}
          title={notice.title}
          body={preview.body}
          status={preview.status || notice.status}
          nextUpdateAt={
            (preview.status || notice.status) === "resolved"
              ? null
              : preview.nextUpdateAt
          }
          pending={publish.isPending}
          error={publish.error ? errorMessage(publish.error) : undefined}
          edit={() => {
            setPreview(undefined);
            publish.reset();
            requestAnimationFrame(() => form.setFocus("body"));
          }}
          publish={() => publish.mutate(preview)}
        />
      )}
      <form
        id="update-form"
        hidden={!!preview}
        noValidate
        onSubmit={form.handleSubmit((values) => setPreview(values))}
      >
        <div className="form-fields">
          <label>
            続報の内容<span className="required">必須</span>
            <textarea
              rows={4}
              maxLength={10_000}
              required
              placeholder="現在の状況や復旧した作業を入力してください。"
              aria-invalid={Boolean(errors.body)}
              {...form.register("body")}
            />
            <FormError message={errors.body?.message} />
          </label>
          <div className="field-row">
            <label>
              更新後の状態
              <select {...form.register("status")}>
                <option value="">現在の状態を使用</option>
                <IncidentOptions />
              </select>
            </label>
            <label>
              次回更新の目安
              <input
                type="datetime-local"
                {...form.register("nextUpdateAt")}
                disabled={status === "resolved"}
              />
              <span className="field-help">
                入力を変えるか、空欄にして予定を解除できます。
              </span>
              <FormError message={errors.nextUpdateAt?.message} />
            </label>
          </div>
        </div>
        <Footer submit="続報の内容を確認" pending={publish.isPending} />
      </form>
    </Modal>
  );
}

function SuspendDialog({ user }: { user: User }) {
  const client = useQueryClient();
  const restoring = Boolean(user.suspended);
  const change = useMutation({
    mutationFn: () =>
      api.PATCH("/api/admin/users/{id}", {
        params: { path: { id: user.id } },
        body: { suspended: !restoring },
      }),
    onSuccess: async () => {
      close();
      toast(
        restoring ? "手動停止を解除しました。" : "pi-poの利用を停止しました。",
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: usersQuery.queryKey }),
        client.invalidateQueries({ queryKey: ["admin", "notice-status"] }),
      ]);
    },
  });

  return (
    <Modal
      id="suspend"
      title={
        restoring ? "手動停止を解除しますか？" : "pi-poの利用を停止しますか？"
      }
      small
      pending={change.isPending}
    >
      <form
        id="suspend-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!change.isPending) change.mutate();
        }}
      >
        <div id="suspend-body" className="suspend-body">
          <p>
            <strong>{user.name}</strong>さんの
            {restoring
              ? "手動停止を解除します。社員台帳でも有効な場合にpi-poを利用できるようになります。"
              : "pi-poへのアクセスを停止します。ITからのお知らせとグループチャットを利用できなくなります。"}
          </p>
          {!restoring && (
            <p className={`small ${styles.suspendNote}`}>
              社員台帳の同期による再有効化では、手動停止は解除されません。
            </p>
          )}
        </div>
        <FormError
          id="suspend-error"
          message={change.error ? errorMessage(change.error) : undefined}
        />
        <Footer
          submit={restoring ? "手動停止を解除する" : "利用を停止する"}
          id="suspend-submit"
          pending={change.isPending}
          danger={!restoring}
        />
      </form>
    </Modal>
  );
}

export function Dialogs() {
  const dialog = useAdminStore((state) => state.dialog);
  if (dialog?.kind === "compose") return <ComposeDialog />;
  if (dialog?.kind === "update")
    return <UpdateDialog key={dialog.notice.id} notice={dialog.notice} />;
  if (dialog?.kind === "suspend")
    return <SuspendDialog key={dialog.user.id} user={dialog.user} />;
  return null;
}
