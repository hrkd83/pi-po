import { create } from "zustand";
import type { Notice, User } from "./api";

type DialogState =
  | { kind: "compose" }
  | { kind: "update"; notice: Notice }
  | { kind: "suspend"; user: User };
interface Toast {
  id: number;
  message: string;
  error: boolean;
}

interface AdminState {
  search: string;
  includeStopped: boolean;
  dialog: DialogState | null;
  toasts: Toast[];
  setSearch: (value: string) => void;
  setIncludeStopped: (value: boolean) => void;
  setDialog: (value: DialogState | null) => void;
  removeToast: (id: number) => void;
  addToast: (message: string, error?: boolean) => void;
  reset: () => void;
}

export const useAdminStore = create<AdminState>((set, get) => {
  let nextToastId = 0;
  return {
    search: "",
    includeStopped: true,
    dialog: null,
    toasts: [],
    setSearch: (search) => set({ search }),
    setIncludeStopped: (includeStopped) => set({ includeStopped }),
    setDialog: (dialog) => set({ dialog }),
    removeToast: (id) =>
      set(({ toasts }) => ({
        toasts: toasts.filter((item) => item.id !== id),
      })),
    addToast: (message, error = false) => {
      const id = ++nextToastId;
      set(({ toasts }) => ({ toasts: [...toasts, { id, message, error }] }));
      setTimeout(() => get().removeToast(id), error ? 7000 : 4500);
    },
    reset: () =>
      set({ search: "", includeStopped: true, dialog: null, toasts: [] }),
  };
});

export const toast = (message: string, error?: boolean) =>
  useAdminStore.getState().addToast(message, error);
