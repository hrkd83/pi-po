import { useEffect } from "react";
import { create } from "zustand";
import { observePushRegistration } from "./notifications";
import { useSession } from "./session";

export type PushStatus =
  "checking" | "registered" | "denied" | "unconfigured" | "failed";

export const usePush = create<{
  status: PushStatus;
  attempt: number;
  retry: () => void;
}>((set) => ({
  status: "checking",
  attempt: 0,
  retry: () => set((state) => ({ attempt: state.attempt + 1 })),
}));

// Run once per authenticated session, independently of the active route.
export function usePushRegistration() {
  const token = useSession((state) => (state.user ? state.token : null));
  const attempt = usePush((state) => state.attempt);
  useEffect(() => {
    usePush.setState({ status: "checking" });
    if (!token) return;
    return observePushRegistration(token, (status) =>
      usePush.setState({ status }),
    );
  }, [token, attempt]);
}
