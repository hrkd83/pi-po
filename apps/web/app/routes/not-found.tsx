import { Link } from "react-router";
import { ADMIN_HOME } from "../paths";
import { EmptyState } from "../ui";

export default function NotFound() {
  return (
    <section className="panel">
      <EmptyState
        icon="info"
        title="ページが見つかりません"
        description="管理メニューから開き直してください。"
      >
        <Link className="button button-primary" to={ADMIN_HOME}>
          発信ホームへ戻る
        </Link>
      </EmptyState>
    </section>
  );
}
