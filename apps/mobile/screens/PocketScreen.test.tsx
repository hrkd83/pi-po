import {
  act,
  render,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "@pocket/api-client";
import { useRouter } from "expo-router";
import "../lib/i18n";
import * as session from "../lib/session";
import { register, authenticate } from "../lib/passkeys";
import { saveToken } from "../lib/storage";
import { PocketScreen } from "./PocketScreen";

jest.mock("expo-localization", () => ({
  getLocales: () => [{ languageTag: "ja-JP" }],
}));
jest.mock("expo-router", () => ({ useRouter: jest.fn() }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("../components/QRScanner", () => () => null);
jest.mock("../lib/capture-protection", () => ({
  CaptureGuard: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("../lib/storage", () => ({ saveToken: jest.fn(async () => {}) }));
jest.mock("../lib/passkeys", () => ({
  register: jest.fn(async () => ({ id: "credential" })),
  authenticate: jest.fn(async () => ({
    id: "credential",
    response: { signature: "signed" },
  })),
}));
jest.mock("../lib/notifications", () => ({}));

afterEach(() => {
  jest.restoreAllMocks();
  session.queryClient.clear();
  session.useSession.setState(session.useSession.getInitialState(), true);
});

test("a scanned QR can register a passkey and sign in after matching the PC confirmation", async () => {
  const code = "ab".repeat(21) + "c";
  const replace = jest.fn();
  jest
    .mocked(useRouter)
    .mockReturnValue({ replace } as unknown as ReturnType<typeof useRouter>);
  let confirmed = false;
  const employee = { id: "employee", name: "田中", role: "employee" };
  const request = jest.fn(async (path: string) => {
    switch (path) {
      case "/api/session":
        return { user: confirmed ? employee : null, demoMode: false };
      case "/api/enrollment/options":
        return {
          options: { challenge: "create" },
          transactionId: "registration",
        };
      case "/api/enrollment/register":
        return { confirmationCode: "023445" };
      case "/api/auth/passkey/options":
        return {
          options: { challenge: "sign" },
          transactionId: "authentication",
        };
      case "/api/auth/passkey/verify":
        if (!confirmed)
          throw new ApiError(401, "パスキーが有効ではありません。");
        return { user: employee, token: "issued" };
      case "/api/groups":
        return { groups: [] };
      case "/api/alerts":
        return { alerts: [] };
      default:
        throw new Error("Unexpected request");
    }
  });
  jest
    .spyOn(session, "pocketApi")
    .mockReturnValue({ request } as unknown as ReturnType<
      typeof session.pocketApi
    >);
  session.useSession.setState({ hydrated: true, enrollmentCode: code });
  const page = await render(
    <QueryClientProvider client={session.queryClient}>
      <PocketScreen tab="alerts" enrollment />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  expect(await screen.findByText("登録用QRを読み取りました")).toBeOnTheScreen();
  expect(screen.queryByDisplayValue(code)).toBeNull();
  await user.press(
    screen.getByRole("button", { name: "この端末にパスキーを作成" }),
  );
  expect(await screen.findByText("023445")).toBeOnTheScreen();
  expect(request).toHaveBeenCalledWith("/api/enrollment/options", {
    method: "POST",
    body: { code },
  });
  expect(register).toHaveBeenCalledWith({ challenge: "create" });
  expect(request).toHaveBeenCalledWith("/api/enrollment/register", {
    method: "POST",
    body: { transactionId: "registration", response: { id: "credential" } },
  });
  await user.press(screen.getByRole("button", { name: "承認後にログイン" }));
  expect(
    await screen.findByText(
      "会社PCで登録を確定した後、登録したパスキーでログインしてください。",
    ),
  ).toBeOnTheScreen();
  expect(saveToken).not.toHaveBeenCalled();
  confirmed = true;
  await user.press(screen.getByRole("button", { name: "承認後にログイン" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  expect(authenticate).toHaveBeenCalledWith({ challenge: "sign" });
  expect(request).toHaveBeenCalledWith("/api/auth/passkey/verify", {
    method: "POST",
    body: {
      transactionId: "authentication",
      client: "app",
      response: { id: "credential", response: { signature: "signed" } },
    },
  });
  expect(saveToken).toHaveBeenCalledWith("issued");
  expect(session.useSession.getState().enrollmentCode).toBe("");
  await page.unmount();
});

test("a failed native prompt cannot resubmit the used QR and a fresh code can finish", async () => {
  const first = "a".repeat(43);
  const second = "b".repeat(43);
  jest.mocked(useRouter).mockReturnValue({
    replace: jest.fn(),
    push: jest.fn(),
  } as unknown as ReturnType<typeof useRouter>);
  const request = jest.fn(async (path: string) => {
    if (path === "/api/session") return { user: null, demoMode: false };
    if (path === "/api/enrollment/options") {
      return {
        options: {},
        transactionId: "fresh",
        confirmationCode: "829301",
      };
    }
    if (path === "/api/enrollment/register")
      return { confirmationCode: "829301" };
    throw new Error("Unexpected request");
  });
  jest
    .spyOn(session, "pocketApi")
    .mockReturnValue({ request } as unknown as ReturnType<
      typeof session.pocketApi
    >);
  jest
    .mocked(register)
    .mockRejectedValueOnce({
      error: "BadConfiguration",
      message: "private details",
    });
  session.useSession.setState({ hydrated: true, enrollmentCode: first });
  const page = await render(
    <QueryClientProvider client={session.queryClient}>
      <PocketScreen tab="alerts" enrollment />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const button = "この端末にパスキーを作成";
  await user.press(await screen.findByRole("button", { name: button }));
  expect(await screen.findByText(/P01/)).toBeOnTheScreen();
  expect(screen.queryByText(/private details/)).toBeNull();
  expect(screen.queryByRole("button", { name: button })).toBeNull();
  expect(screen.getByText(/前のQRは使えません/)).toBeOnTheScreen();
  expect(
    request.mock.calls.filter(([p]) => p === "/api/enrollment/options"),
  ).toHaveLength(1);
  await act(async () =>
    session.useSession.getState().setEnrollmentCode(second),
  );
  await user.press(await screen.findByRole("button", { name: button }));
  expect(await screen.findByText("829301")).toBeOnTheScreen();
  expect(request).toHaveBeenCalledWith("/api/enrollment/options", {
    method: "POST",
    body: { code: second },
  });
  expect(
    request.mock.calls.filter(([p]) => p === "/api/enrollment/register"),
  ).toHaveLength(1);
  await page.unmount();
});
