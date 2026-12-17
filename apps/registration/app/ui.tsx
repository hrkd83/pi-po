import { piPoLogo } from "@pocket/design-tokens";
import { errorMessage } from "./api";

export type Notify = (message: string, error?: boolean) => void;

export function Brand() {
  return (
    <a className="brand" href="/setup/" aria-label="pi-po（ピーポ）初回登録">
      <img src={piPoLogo} width="126" height="36" alt="pi-po" />
      <small>初回登録</small>
    </a>
  );
}

export function Avatar({ person }: { person: { name: string } }) {
  return (
    <span className="avatar" aria-hidden="true">
      {Array.from(person.name || "P")[0]}
    </span>
  );
}

export function InitialLoading() {
  return (
    <div className="initial-loading" role="status">
      <span className="loading-dot" />
      pi-poを開いています
    </div>
  );
}

export function ErrorPanel({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  if (!error) return null;
  return (
    <div className="error-panel" role="alert">
      <span>{errorMessage(error)}</span>
      <button type="button" className="text-button" onClick={retry}>
        再試行
      </button>
    </div>
  );
}
