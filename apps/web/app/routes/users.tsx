import { useQuery } from "@tanstack/react-query";
import { isActive, usersQuery } from "../api";
import { Icon } from "../icons";
import { hasAdminSession, queryClient } from "../query-client";
import { useAdminStore } from "../store";
import {
  Avatar,
  ErrorPanel,
  PageHeading,
  RefreshButton,
  roleLabel,
} from "../ui";
import { useSession } from "../auth";

export async function clientLoader() {
  if (await hasAdminSession()) {
    await queryClient.ensureQueryData(usersQuery).catch(() => undefined);
  }
  return null;
}

export default function Users() {
  const session = useSession();
  const query = useQuery(usersQuery);
  const search = useAdminStore((state) => state.search);
  const includeStopped = useAdminStore((state) => state.includeStopped);
  const setSearch = useAdminStore((state) => state.setSearch);
  const setIncludeStopped = useAdminStore((state) => state.setIncludeStopped);
  const setDialog = useAdminStore((state) => state.setDialog);
  const users =
    query.data?.filter(
      (user) =>
        (includeStopped || isActive(user)) &&
        user.name
          .toLocaleLowerCase("ja")
          .includes(search.trim().toLocaleLowerCase("ja")),
    ) ?? [];
  const refresh = () => {
    void query.refetch();
  };
  return (
    <>
      <PageHeading
        title="社員の利用管理"
        subtitle="社員の利用資格と、pi-poの手動停止を管理します。"
      >
        <RefreshButton pending={query.isFetching} refresh={refresh} />
      </PageHeading>
      <ErrorPanel error={query.error} retry={refresh} />
      <section className="panel">
        <div className="users-toolbar">
          <label className="search-input">
            <Icon name="search" />
            <span className="visually-hidden">社員を検索</span>
            <input
              id="employee-search"
              type="search"
              placeholder="社員名で検索"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="toggle-label">
            <input
              id="include-stopped"
              type="checkbox"
              checked={includeStopped}
              onChange={(event) => setIncludeStopped(event.target.checked)}
            />
            停止中の社員も表示
          </label>
        </div>
        <div className="table-scroller">
          <table className="users-table">
            <thead>
              <tr>
                <th scope="col">社員</th>
                <th scope="col" className="role-column">
                  権限
                </th>
                <th scope="col">利用状態</th>
                <th scope="col">
                  <span className="visually-hidden">操作</span>
                </th>
              </tr>
            </thead>
            <tbody id="users-table-body">
              {!users.length && (
                <tr>
                  <td colSpan={4}>
                    <div className="small-empty">
                      {query.isPending
                        ? "社員情報を取得しています…"
                        : query.error
                          ? "社員情報を取得できませんでした。"
                          : "条件に一致する社員はいません。"}
                    </div>
                  </td>
                </tr>
              )}
              {users.map((user, index) => {
                const active = isActive(user);
                return (
                  <tr
                    key={user.id}
                    className={active ? undefined : "stopped-row"}
                  >
                    <td>
                      <div className="person-cell">
                        <Avatar person={user} index={index} />
                        <div>
                          <strong>{user.name}</strong>
                          {user.email && <p>{user.email}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="role-column">
                      <span className="muted small">{roleLabel(user)}</span>
                    </td>
                    <td>
                      <span
                        className={`chip ${active ? "chip-teal" : user.suspended ? "chip-red" : "chip-amber"}`}
                      >
                        {active ? (
                          <>
                            <i className="status-dot" /> 利用可能
                          </>
                        ) : user.suspended ? (
                          "手動停止中"
                        ) : (
                          "社員台帳で停止"
                        )}
                      </span>
                    </td>
                    <td>
                      {user.id === session.user?.id ? (
                        <span className="small muted">ご自身のアカウント</span>
                      ) : (
                        <button
                          type="button"
                          className="button button-small button-secondary"
                          onClick={() => setDialog({ kind: "suspend", user })}
                        >
                          {user.suspended ? "手動停止を解除" : "利用を停止"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="table-caption">
          <Icon name="shield" />
          手動停止は、社員情報の同期で自動的に解除されません。
        </div>
      </section>
    </>
  );
}
