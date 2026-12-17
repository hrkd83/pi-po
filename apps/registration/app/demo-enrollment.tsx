import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { api, demoUsersQuery, errorMessage, sessionQuery } from "./api";
import type { Notify } from "./ui";

export function DemoEnrollmentForm({ notify }: { notify: Notify }) {
  const client = useQueryClient();
  const users = useQuery(demoUsersQuery);
  const form = useForm<{ userId: string }>();
  const enrollment = useMutation({
    mutationFn: async (userId: string) => {
      await api.POST("/api/demo/enrollment", { body: { userId } });
      await client.invalidateQueries({ queryKey: sessionQuery.queryKey });
    },
    onError: (error) => notify(errorMessage(error), true),
  });

  return (
    <form
      className="demo-box"
      id="demo-form"
      onSubmit={form.handleSubmit(({ userId }) => {
        const selectedId = userId || users.data?.users[0]?.id;
        if (selectedId) enrollment.mutate(selectedId);
      })}
    >
      <h3>デモアカウント</h3>
      <label className="visually-hidden" htmlFor="demo-user">
        デモアカウント
      </label>
      <select id="demo-user" required {...form.register("userId")}>
        {users.data?.users.map((user) => (
          <option key={user.id} value={user.id}>
            {user.name} — {user.role === "admin" ? "IT発信担当" : "社員"}
          </option>
        ))}
      </select>
      <button
        type="submit"
        className="button button-secondary button-wide"
        disabled={enrollment.isPending || !users.data?.users.length}
      >
        このデモアカウントで本人確認
      </button>
      {users.error && (
        <p className="form-error" role="alert">
          {errorMessage(users.error)}
        </p>
      )}
    </form>
  );
}
