import { useQuery } from "@tanstack/react-query";
import { NavLink, Outlet, useLocation } from "react-router";
import styles from "../admin.module.css";
import { sessionQuery, type Session } from "../api";
import { AccessLimited, Login, useLogout } from "../auth";
import { Dialogs } from "../dialogs";
import { Icon, type IconName } from "../icons";
import { ADMIN_ALERTS, ADMIN_HOME, ADMIN_USERS, SETUP_HOME } from "../paths";
import { Avatar, Brand, ErrorPanel, InitialLoading, roleLabel } from "../ui";

const navigation = [
  { path: ADMIN_HOME, icon: "home", title: "発信ホーム" },
  { path: ADMIN_ALERTS, icon: "bell", title: "お知らせ管理" },
  { path: ADMIN_USERS, icon: "people", title: "社員の利用管理" },
] satisfies { path: string; icon: IconName; title: string }[];

function AdminShell({
  session,
  user,
}: {
  session: Session;
  user: NonNullable<Session["user"]>;
}) {
  const location = useLocation();
  const connection = useQuery({ ...sessionQuery, refetchInterval: 30000 });
  const offline = connection.isPaused || connection.isError;
  const logout = useLogout();
  const current =
    navigation.find(
      ({ path }) =>
        path === location.pathname ||
        (path !== ADMIN_HOME && location.pathname.startsWith(`${path}/`)),
    )?.title ?? "発信ホーム";

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav className="navigation" aria-label="管理メニュー">
          {navigation.map(({ path, icon, title }) => (
            <NavLink
              end={path === ADMIN_HOME}
              className={({ isActive }) =>
                `nav-item ${styles.navLink}${isActive ? " active" : ""}`
              }
              to={path}
              key={path}
            >
              <Icon name={icon} />
              {title}
            </NavLink>
          ))}
          <a className={`nav-item ${styles.navLink}`} href={SETUP_HOME}>
            <Icon name="key" />
            パスキー登録 <Icon name="arrow" />
          </a>
        </nav>
        <div className="sidebar-bottom">
          <hr className="sidebar-divider" />
          <div className="session-user">
            <Avatar person={user} />
            <div>
              <strong>{user.name}</strong>
              <p>{roleLabel(user)}</p>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="ログアウト"
              title="ログアウト"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
            >
              <Icon name="logout" />
            </button>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            発信管理 <span>/</span> <strong>{current}</strong>
          </div>
          <div className="topbar-status">
            {session.demoMode && (
              <span className="chip demo-chip">デモ環境</span>
            )}
            {offline ? (
              <button
                type="button"
                className="text-button"
                onClick={() => void connection.refetch()}
              >
                接続を再試行
              </button>
            ) : (
              <span>
                <i className="status-dot" /> pi-poに接続
              </span>
            )}
            {session.demoMode && (
              <a href="/">
                社員アプリ <Icon name="arrow" />
              </a>
            )}
          </div>
        </header>
        <main className="content" id="main-content" tabIndex={-1}>
          {offline && (
            <p role="alert" className="error-panel">
              接続を確認できません。表示中の情報は最新でない可能性があります。
            </p>
          )}
          <Outlet context={session} />
        </main>
      </div>
      <Dialogs />
    </div>
  );
}

export function meta() {
  return [{ title: "pi-po — IT部門の発信管理" }];
}

export default function AdminLayout() {
  const query = useQuery(sessionQuery);
  if (query.isPending) return <InitialLoading />;

  if (!query.data) {
    return (
      <div className="initial-loading">
        <section className="panel access-card">
          <Brand />
          <ErrorPanel error={query.error} retry={() => void query.refetch()} />
          <a className="login-back" href={SETUP_HOME}>
            パスキーを登録
          </a>
        </section>
      </div>
    );
  }

  const session = query.data;
  if (session.user?.role === "admin")
    return (
      <AdminShell key={session.user.id} session={session} user={session.user} />
    );
  return session.user ? (
    <AccessLimited user={session.user} demoMode={session.demoMode} />
  ) : (
    <Login session={session} />
  );
}
