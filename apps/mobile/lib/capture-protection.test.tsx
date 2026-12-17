import {
  act,
  render,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import {
  allowScreenCaptureAsync,
  preventScreenCaptureAsync,
  enableAppSwitcherProtectionAsync,
  disableAppSwitcherProtectionAsync,
} from "expo-screen-capture";
import { Text } from "react-native";
import "./i18n";
import {
  CaptureGuard,
  CaptureProtectionProvider,
} from "./capture-protection.native";

jest.mock("expo-localization", () => ({
  getLocales: () => [{ languageTag: "ja-JP" }],
}));
jest.mock("expo-screen-capture", () => ({
  allowScreenCaptureAsync: jest.fn(async () => {}),
  enableAppSwitcherProtectionAsync: jest.fn(async () => {}),
  disableAppSwitcherProtectionAsync: jest.fn(async () => {}),
  preventScreenCaptureAsync: jest.fn(async () => {}),
}));

const prevent = jest.mocked(preventScreenCaptureAsync);
const allow = jest.mocked(allowScreenCaptureAsync);
const protectedMessage = "従業員向けのお知らせ";

function employeeScreen() {
  return (
    <CaptureProtectionProvider>
      <CaptureGuard>
        <Text>{protectedMessage}</Text>
      </CaptureGuard>
    </CaptureProtectionProvider>
  );
}

beforeEach(() => jest.clearAllMocks());

test("keeps employee content hidden after failed protection until a retry succeeds", async () => {
  prevent.mockRejectedValueOnce(new Error("Window is not ready"));
  const page = await render(employeeScreen());
  expect(
    await screen.findByText(
      "画面の保護を開始できませんでした。もう一度お試しください。",
    ),
  ).toBeOnTheScreen();
  expect(screen.queryByText(protectedMessage)).toBeNull();
  await userEvent
    .setup()
    .press(screen.getByRole("button", { name: "画面の保護を再試行" }));
  expect(await screen.findByText(protectedMessage)).toBeOnTheScreen();
  expect(allow).not.toHaveBeenCalled();
  await page.unmount();
  await waitFor(() => expect(allow).toHaveBeenCalledTimes(1));
});

test("releases a pending old root before protecting its replacement", async () => {
  let finishFirst!: () => void;
  prevent.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finishFirst = resolve;
      }),
  );
  const first = await render(employeeScreen());
  expect(screen.getByText("画面の保護を確認しています。")).toBeOnTheScreen();
  expect(screen.queryByText(protectedMessage)).toBeNull();
  expect(prevent).toHaveBeenCalledTimes(1);
  await first.unmount();

  const next = await render(employeeScreen());
  expect(screen.queryByText(protectedMessage)).toBeNull();
  expect(prevent).toHaveBeenCalledTimes(1);
  await act(async () => {
    finishFirst();
  });
  expect(await screen.findByText(protectedMessage)).toBeOnTheScreen();
  expect(prevent).toHaveBeenCalledTimes(2);
  expect(allow).toHaveBeenCalledTimes(1);
  expect(allow.mock.invocationCallOrder[0]).toBeLessThan(
    prevent.mock.invocationCallOrder[1],
  );
  await next.unmount();
  await waitFor(() => expect(allow).toHaveBeenCalledTimes(2));
});

test("requires switcher protection before showing content on iPhone", async () => {
  const enable = jest.mocked(enableAppSwitcherProtectionAsync);
  enable.mockRejectedValueOnce(new Error("Blur overlay unavailable"));
  const page = await render(employeeScreen());
  const retry = await screen.findByRole("button", {
    name: "画面の保護を再試行",
  });
  expect(screen.queryByText(protectedMessage)).toBeNull();
  await userEvent.setup().press(retry);
  expect(await screen.findByText(protectedMessage)).toBeOnTheScreen();
  expect(enable).toHaveBeenLastCalledWith(1);
  await page.unmount();
  await waitFor(() =>
    expect(disableAppSwitcherProtectionAsync).toHaveBeenCalledTimes(1),
  );
});
