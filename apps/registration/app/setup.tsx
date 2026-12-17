import { ApiError } from "@pocket/api-client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { useForm } from "react-hook-form";
import {
  api,
  errorMessage,
  responseData,
  sessionQuery,
  type Enrollment,
  type RegistrationSession,
} from "./api";
import { DemoEnrollmentForm } from "./demo-enrollment";
import { Devices } from "./devices";
import { Icon } from "./icons";
import { Avatar, Brand, ErrorPanel, InitialLoading, type Notify } from "./ui";

const steps = [
  ["会社PC", "本人確認"],
  ["スマホ", "パスキー作成"],
  ["会社PC", "登録確定"],
];

function RegistrationCard({
  step,
  children,
  user,
}: {
  step: number;
  children: ReactNode;
  user?: RegistrationSession["enrollmentUser"];
}) {
  return (
    <div className="registration-flow">
      <div className="registration-intro">
        <div className="registration-copy">
          <h1>
            <span>スマホに、</span>
            <span>
              <em>パスキー</em>を登録。
            </span>
          </h1>
          <p>
            次回からは顔認証や指紋、端末のPINで
            <br />
            pi-poにログインできます。
          </p>
        </div>
        <Devices step={step} />
      </div>
      <section className="registration-card">
        <ol className="enrollment-steps" aria-label="登録の手順">
          {steps.map(([where, action], index) => (
            <li
              key={action}
              aria-current={index === step ? "step" : undefined}
              className={index < step ? "done" : ""}
            >
              <span>
                {index < step ? (
                  <>
                    <Icon name="check" />
                    <span className="visually-hidden">完了</span>
                  </>
                ) : (
                  index + 1
                )}
              </span>
              <div>
                <small>{where}</small>
                {action}
              </div>
            </li>
          ))}
        </ol>
        {user && (
          <div className="registration-user">
            <Avatar person={user} />
            <strong>{user.name}</strong>
            <span className="verified">
              <Icon name="check" />
              本人確認済み
            </span>
          </div>
        )}
        <div id="enrollment-progress">{children}</div>
        {step < steps.length && (
          <p className="enrollment-security-note">
            <Icon name="shield" />
            登録用QRと照合コードは、ほかの人に見せたり送ったりしないでください。
          </p>
        )}
      </section>
    </div>
  );
}

function DemoLink({ link, notify }: { link: string; notify: Notify }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      notify("登録リンクをコピーしました。");
    } catch {
      notify(
        "登録リンクをコピーできませんでした。QRを読み取ってください。",
        true,
      );
    }
  };
  return (
    <button type="button" className="text-button" onClick={() => void copy()}>
      登録リンクをコピー
    </button>
  );
}

function hasExpired(error: unknown) {
  return error instanceof ApiError && [404, 410].includes(error.status);
}

function ticketInvalid(error: unknown) {
  return error instanceof ApiError && [401, 403].includes(error.status);
}

function QRRegistration({
  session,
  notify,
}: {
  session: RegistrationSession;
  notify: Notify;
}) {
  const [enrollment, setEnrollment] = useState<Enrollment>();
  const [confirmed, setConfirmed] = useState(false);
  const [now, setNow] = useState(0);
  const form = useForm<{ matched: boolean }>({
    defaultValues: { matched: false },
  });
  const start = useMutation({
    mutationFn: async () =>
      responseData(await api.POST("/api/enrollment/start")),
    onSuccess: (result) => {
      form.reset();
      setNow(Date.now());
      setEnrollment(result);
    },
  });
  const progress = useQuery({
    queryKey: ["enrollment", enrollment?.code],
    enabled:
      !!enrollment && !confirmed && now < Date.parse(enrollment.expiresAt),
    queryFn: async ({ signal }) =>
      responseData(
        await api.GET("/api/enrollment/status", {
          params: { query: { code: enrollment?.code ?? "" } },
          signal,
        }),
      ),
    refetchInterval: ({ state }) =>
      state.data?.status === "confirmed" ||
      hasExpired(state.error) ||
      ticketInvalid(state.error)
        ? false
        : 1800,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  const status = progress.data?.status;
  const expiresAt = Date.parse(
    progress.data?.expiresAt ?? enrollment?.expiresAt ?? "",
  );
  const remaining = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const expired = hasExpired(progress.error) || remaining === 0;
  const confirm = useMutation({
    mutationFn: (registration: Enrollment) =>
      api.POST("/api/enrollment/confirm", {
        body: {
          code: registration.code,
          confirmationCode: registration.confirmationCode,
        },
      }),
    onSuccess: () => {
      setConfirmed(true);
      setEnrollment(undefined);
    },
  });
  const user = session.enrollmentUser;
  const reauth = [start.error, progress.error, confirm.error].some(
    ticketInvalid,
  );

  useEffect(() => {
    if (!enrollment || confirmed || status === "confirmed" || expired || reauth)
      return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [enrollment, confirmed, expired, reauth, status]);

  if (confirmed || status === "confirmed") {
    return (
      <RegistrationCard step={3} user={user}>
        <div className="enrollment-success" role="status">
          <div className="success-icon">
            <Icon name="check" />
          </div>
          <h2>パスキーの登録を確定しました</h2>
          <p>
            スマホのpi-poで「承認後にログイン」を選び、お知らせを開いてください。
          </p>
          {user?.role === "admin" && (
            <a className="button button-primary" href="/admin/">
              管理Webでログイン
            </a>
          )}
          <p className="small">このPCの画面は閉じて構いません。</p>
        </div>
      </RegistrationCard>
    );
  }

  if (reauth) {
    return (
      <RegistrationCard step={0}>
        <div role="alert">
          <h2>本人確認をやり直してください</h2>
          <p>
            PCでの登録を継続できませんでした。会社のアカウントと登録の有効期限をご確認ください。
          </p>
        </div>
        <a
          className="button button-primary button-wide"
          href={session.entraEnabled ? "/api/entra/start" : "/setup/"}
        >
          本人確認に戻る
        </a>
      </RegistrationCard>
    );
  }

  if (!enrollment || expired) {
    return (
      <RegistrationCard step={1} user={user}>
        <h2>
          {expired && enrollment
            ? "登録用QRの期限が切れました"
            : "スマホでpi-poを開いてください"}
        </h2>
        <p>
          {enrollment
            ? "新しいQRを表示して、アプリでもう一度読み取ってください。"
            : "アプリの「登録用QRを読み取る」を選び、カメラを起動します。準備ができたら、このPCで5分間有効なQRを表示します。"}
        </p>
        {start.error && (
          <p role="alert" className="form-error">
            {errorMessage(start.error)}
          </p>
        )}
        <button
          type="button"
          className="button button-primary button-wide"
          onClick={() => {
            confirm.reset();
            start.mutate();
          }}
          disabled={start.isPending}
        >
          <Icon name="qr" />
          {start.isPending
            ? "QRを発行しています…"
            : enrollment
              ? "新しいQRを表示する"
              : "登録用QRを表示する"}
        </button>
      </RegistrationCard>
    );
  }

  const started = status === "started";
  const ready = status === "ready";
  const showQr = !started && !ready;
  const validQr = /^data:image\/(png|svg\+xml|jpeg);/i.test(
    enrollment.qrDataUrl,
  );
  return (
    <RegistrationCard step={ready ? 2 : 1} user={user}>
      <h2 aria-live="polite">
        {ready
          ? "照合コードを確認してください"
          : started
            ? "スマホでパスキーを作成してください"
            : "pi-poでQRを読み取ってください"}
      </h2>
      <p>
        {ready
          ? "スマホのpi-poにも、次の6桁の数字が表示されていますか？"
          : started
            ? "QRを読み取りました。スマホの案内に沿って本人確認を進め、照合コードが表示されたらこのPCに戻ってください。"
            : "アプリで「この端末にパスキーを作成」を押し、作成後にこのPCに戻ってください。"}
      </p>
      <div className={showQr ? "pairing" : undefined}>
        {showQr && (
          <div className="qr-layout">
            <div className="qr-box">
              {validQr ? (
                <img
                  draggable="false"
                  src={enrollment.qrDataUrl}
                  alt="スマホのpi-poアプリで読み取る登録用QR"
                />
              ) : (
                <p role="alert">
                  QRを表示できませんでした。ページを開き直してください。
                </p>
              )}
            </div>
            {session.demoMode && (
              <DemoLink link={enrollment.enrollmentUrl} notify={notify} />
            )}
          </div>
        )}
        <div className="verification">
          <div>
            <p>照合コード</p>
            <div className="confirmation-code">
              {enrollment.confirmationCode}
            </div>
          </div>
          <div>
            <p>残り時間</p>
            <span id="enrollment-countdown" role="timer">
              {Math.floor(remaining / 60)}:
              {String(remaining % 60).padStart(2, "0")}
            </span>
          </div>
        </div>
      </div>
      {start.isPending ? (
        <p className="enrollment-wait" role="status">
          <span className="loading-dot" />
          新しいQRを発行しています…
        </p>
      ) : progress.error || progress.isPaused ? (
        <ErrorPanel
          error={
            progress.error ??
            new Error("通信が途切れました。再接続をお待ちください。")
          }
          retry={() => void progress.refetch()}
        />
      ) : ready ? (
        <form
          id="enrollment-confirm-form"
          className="enrollment-confirm"
          onSubmit={form.handleSubmit(({ matched }) => {
            if (matched && !confirm.isPending) confirm.mutate(enrollment);
          })}
        >
          <label>
            <input
              id="code-match"
              type="checkbox"
              required
              {...form.register("matched")}
            />
            PCとスマホに表示された照合コードが一致しています
          </label>
          <p className="small">
            一致しない場合は登録を確定せず、この画面を閉じてください。
          </p>
          {confirm.error && (
            <p role="alert" className="form-error">
              {errorMessage(confirm.error)}
            </p>
          )}
          <button
            className="button button-primary button-wide"
            id="enrollment-confirm-button"
            type="submit"
            disabled={!form.watch("matched") || confirm.isPending}
          >
            {confirm.isPending
              ? "登録を確定しています…"
              : "このパスキーの登録を確定する"}
          </button>
        </form>
      ) : (
        <p className="enrollment-wait" role="status">
          <span className="loading-dot" />
          スマホでのパスキー作成を待っています
        </p>
      )}
      {started && !start.isPending && (
        <div className="enrollment-restart">
          <p className="small" id="restart-note">
            作成に失敗したり、中断した場合はやり直せます。新しいQRを発行すると、進行中の登録は無効になります。
          </p>
          {start.error && (
            <p role="alert" className="form-error">
              {errorMessage(start.error)}
            </p>
          )}
          <button
            type="button"
            className="button button-secondary button-wide"
            aria-describedby="restart-note"
            onClick={() => start.mutate()}
          >
            <Icon name="qr" />
            新しいQRを発行
          </button>
        </div>
      )}
    </RegistrationCard>
  );
}

function SetupContent({
  session,
  notify,
}: {
  session: RegistrationSession;
  notify: Notify;
}) {
  const [params] = useSearchParams();
  const failure = new Map([
    [
      "unavailable",
      "Entra IDに接続できません。時間をおいて再度お試しください。",
    ],
    [
      "identity",
      "本人確認が完了しませんでした。会社のアカウントでやり直してください。",
    ],
    [
      "employee",
      "pi-poの利用対象を確認できませんでした。会社のアカウントをご確認のうえ、IT部門にお問い合わせください。",
    ],
  ]).get(params.get("error") ?? "");
  if (!failure && session.enrollmentUser) {
    return (
      <QRRegistration
        key={session.enrollmentUser.id}
        session={session}
        notify={notify}
      />
    );
  }
  return (
    <RegistrationCard step={0}>
      <h2>会社PCで本人確認</h2>
      <p>
        pi-po（ピーポ）をインストールしたスマホをご用意のうえ、会社のアカウントでサインインしてください。
      </p>
      {failure && (
        <p role="alert" className="form-error">
          {failure}
        </p>
      )}
      {session.entraEnabled ? (
        <a
          className="button button-primary button-wide"
          href="/api/entra/start"
        >
          <Icon name="key" />
          Entra IDで本人確認
          <Icon name="arrow" />
        </a>
      ) : (
        <p className="field-help">
          <Icon name="info" />
          この環境ではEntra ID連携が設定されていません。
        </p>
      )}
      {session.demoMode && (
        <>
          <div className="login-divider">デモ環境で登録を試す</div>
          <DemoEnrollmentForm notify={notify} />
        </>
      )}
    </RegistrationCard>
  );
}

export default function Setup() {
  const session = useQuery(sessionQuery);
  const [feedback, setFeedback] = useState<{
    message: string;
    error: boolean;
  }>();

  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(
      () => setFeedback(undefined),
      feedback.error ? 7000 : 4500,
    );
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  function notify(message: string, error = false) {
    setFeedback({ message, error });
  }

  return (
    <div className="registration-page">
      <header className="registration-header">
        <Brand />
        {session.data?.demoMode && (
          <a href="/">
            社員アプリを開く <Icon name="arrow" />
          </a>
        )}
      </header>
      <main className="registration-content">
        {session.isPending && <InitialLoading />}
        {session.data ? (
          <SetupContent session={session.data} notify={notify} />
        ) : (
          <ErrorPanel
            error={session.error}
            retry={() => void session.refetch()}
          />
        )}
      </main>
      <div
        id="toast-region"
        className="toast-region"
        aria-live="polite"
        aria-atomic="true"
      >
        {feedback && (
          <div className={feedback.error ? "toast error" : "toast"}>
            <Icon name={feedback.error ? "info" : "check"} />
            <span>{feedback.message}</span>
          </div>
        )}
      </div>
    </div>
  );
}
