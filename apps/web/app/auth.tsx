import {
  browserSupportsWebAuthn,
  startAuthentication,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useOutletContext } from "react-router";
import { useForm } from "react-hook-form";
import {
  api,
  demoUsersQuery,
  errorMessage,
  fetchSession,
  responseData,
  sessionQuery,
  type Session,
} from "./api";
import { Broadcast } from "./broadcast";
import { Icon } from "./icons";
import { ADMIN_HOME, SETUP_HOME } from "./paths";
import { toast, useAdminStore } from "./store";
import { Avatar, Brand, roleLabel } from "./ui";

export function useSession() {
  return useOutletContext<Session>();
}

function useRefreshSession() {
  const client = useQueryClient();
  return async () => {
    const session = await fetchSession();
    await client.cancelQueries({ queryKey: ["admin"] });
    client.removeQueries({ queryKey: ["admin"] });
    await client.cancelQueries({ queryKey: sessionQuery.queryKey });
    useAdminStore.getState().reset();
    client.setQueryData(sessionQuery.queryKey, session);
  };
}

export function useLogout() {
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: async () => {
      await api.POST("/api/logout");
      await client.cancelQueries();
      const session = client.getQueryData<Session>(sessionQuery.queryKey);
      client.removeQueries({
        predicate: (item) => item.queryKey[0] !== "session",
      });
      useAdminStore.getState().reset();
      if (session)
        client.setQueryData(sessionQuery.queryKey, {
          ...session,
          user: null,
        });
      await navigate(ADMIN_HOME, { replace: true });
    },
    onError: (error) => toast(errorMessage(error), true),
  });
}

function DemoForm() {
  const users = useQuery(demoUsersQuery);
  const refreshSession = useRefreshSession();
  const form = useForm<{ userId: string }>();
  const login = useMutation({
    mutationFn: async (userId: string) => {
      await api.POST("/api/demo/login", { body: { userId } });
      await refreshSession();
    },
    onError: (error) => toast(errorMessage(error), true),
  });

  return (
    <form
      className="demo-box"
      id="demo-form"
      onSubmit={form.handleSubmit(({ userId }) =>
        login.mutate(userId || users.data?.users[0]?.id || ""),
      )}
    >
      <h3>デモアカウント</h3>
      <label className="visually-hidden" htmlFor="demo-user">
        デモアカウント
      </label>
      <select id="demo-user" required {...form.register("userId")}>
        {users.data?.users.map((user) => (
          <option key={user.id} value={user.id}>
            {user.name} — {roleLabel(user)}
          </option>
        ))}
      </select>
      <button
        type="submit"
        className="button button-secondary button-wide"
        disabled={login.isPending || !users.data?.users.length}
      >
        このアカウントでログイン
      </button>
      {users.error && (
        <p className="form-error" role="alert">
          {errorMessage(users.error)}
        </p>
      )}
    </form>
  );
}

export function Login({ session }: { session: Session }) {
  const refreshSession = useRefreshSession();
  const passkey = useMutation({
    mutationFn: async () => {
      if (!browserSupportsWebAuthn()) {
        throw new Error(
          "このブラウザはパスキーに対応していません。対応ブラウザから開いてください。",
        );
      }
      const { options, transactionId } = responseData(
        await api.POST("/api/auth/passkey/options"),
      );
      const response = await startAuthentication({
        optionsJSON:
          options as unknown as PublicKeyCredentialRequestOptionsJSON,
      });
      await api.POST("/api/auth/passkey/verify", {
        body: { transactionId, response: { ...response } },
      });
      await refreshSession();
    },
  });

  return (
    <div className="sign-in">
      <header className="sign-in-header">
        <Brand />
        {session.demoMode && (
          <a className="login-back" href="/">
            社員アプリを開く <Icon name="arrow" />
          </a>
        )}
      </header>
      <main className="login-page">
        <section className="login-story">
          <div className="story-copy">
            <h1>
              ITの最新情報を、
              <br />
              <span>一人ひとりへ。</span>
            </h1>
            <p>
              障害の第一報から復旧のお知らせ、新機能の案内まで、社員のスマホへ直接届けます。
            </p>
          </div>
          <Broadcast />
        </section>
        <section className="login-form-side">
          <div className="login-card">
            <div className="login-icon">
              <Icon name="shield" />
            </div>
            <h2>発信管理にログイン</h2>
            <p>
              IT部門の発信担当者専用です。
              <br />
              pi-poに登録したパスキーを使います。
            </p>
            <button
              type="button"
              id="passkey-button"
              className="button button-primary button-wide"
              disabled={passkey.isPending}
              onClick={() => passkey.mutate()}
            >
              <Icon name="key" />
              {passkey.isPending
                ? "パスキーで本人確認中…"
                : "パスキーでログイン"}
            </button>
            {passkey.error && (
              <div className="form-error" role="alert">
                {errorMessage(passkey.error)}
              </div>
            )}
            <p className="login-notice">
              社内の認証サービスが停止していても、登録済みのパスキーでログインできます。
            </p>
            {session.demoMode && (
              <>
                <div className="login-divider">または、デモを利用</div>
                <DemoForm />
              </>
            )}
            <p className="login-foot">
              はじめて使う方は <a href={SETUP_HOME}>パスキーを登録</a>
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

export function AccessLimited({
  user,
  demoMode,
}: {
  user: NonNullable<Session["user"]>;
  demoMode: boolean;
}) {
  const logout = useLogout();
  return (
    <div className="initial-loading">
      <section className="panel access-card">
        <Brand />
        <div>
          <Avatar person={user} />
        </div>
        <h2>{user.name}さん</h2>
        <p className="muted">発信管理にはIT発信担当の権限が必要です。</p>
        {demoMode ? (
          <a className="button button-primary" href="/">
            社員アプリを開く <Icon name="arrow" />
          </a>
        ) : (
          <p className="muted">
            お知らせやチャットはスマホのpi-poからご利用ください。
          </p>
        )}
        <div>
          <a className="text-button" href={SETUP_HOME}>
            パスキーを登録する
          </a>
        </div>
        <div>
          <button
            type="button"
            className="text-button"
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
          >
            ログアウトしてアカウントを切り替える
          </button>
        </div>
      </section>
    </div>
  );
}
