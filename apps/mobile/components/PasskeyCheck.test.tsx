import { render, screen, userEvent } from "@testing-library/react-native";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { Passkey } from "react-native-passkey";
import configure from "../app.config";
import "../lib/i18n";
import { pocketApi } from "../lib/session";
import { PasskeyCheck } from "./PasskeyCheck.native";

jest.mock("expo-constants", () => ({ expoConfig: null }));
jest.mock("expo-localization", () => ({
  getLocales: () => [{ languageTag: "ja-JP" }],
}));
jest.mock("../lib/session", () => ({ pocketApi: jest.fn() }));
jest.mock("react-native-passkey", () => ({
  Passkey: { getImmediate: jest.fn() },
}));

const rpId = "pilot.example.test";
const appId = "ABC123DEF4.test.example.pipo";
function build(overrides: Record<string, string | undefined> = {}) {
  const settings = {
    POCKET_IPHONE_PILOT: "1",
    POCKET_RP_DOMAIN: rpId,
    EXPO_PUBLIC_API_URL: "https://" + rpId,
    POCKET_APPLE_TEAM_ID: "ABC123DEF4",
    POCKET_IOS_BUNDLE_ID: "test.example.pipo",
    POCKET_APNS_ENVIRONMENT: "production",
    POCKET_PILOT_CDN_HOST: rpId,
    ...overrides,
  };
  const original = { ...process.env };
  try {
    Object.assign(process.env, settings);
    return configure({
      projectRoot: ".",
      staticConfigPath: null,
      packageJsonPath: null,
      config: {
        name: "pi-po",
        slug: "pocket",
        extra: { pilotPasskeyCheck: { host: rpId, appId } },
      },
    });
  } finally {
    for (const key of Object.keys(settings)) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  }
}

const options = { rpId, userVerification: "required", challenge: "test" };
const originalUrl = process.env.EXPO_PUBLIC_API_URL;
const originalPlatform = Platform.OS;
const originalFetch = globalThis.fetch;
const request = jest.fn();

beforeEach(() => {
  Platform.OS = "ios";
  Constants.expoConfig = build();
  process.env.EXPO_PUBLIC_API_URL = "https://" + rpId;
  jest
    .mocked(pocketApi)
    .mockReturnValue({ request } as unknown as ReturnType<typeof pocketApi>);
  request.mockResolvedValue({ options });
  globalThis.fetch = jest.fn().mockResolvedValue({
    status: 200,
    json: async () => ({
      webcredentials: { apps: [appId] },
    }),
  });
});
afterEach(() => {
  if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = originalUrl;
  Platform.OS = originalPlatform;
  globalThis.fetch = originalFetch;
  jest.resetAllMocks();
});

async function run() {
  await render(<PasskeyCheck />);
  expect(request).not.toHaveBeenCalled();
  expect(globalThis.fetch).not.toHaveBeenCalled();
  await userEvent
    .setup()
    .press(screen.getByRole("button", { name: "パスキーの接続を確認" }));
}

test("checks public configuration and local credentials only on demand", async () => {
  await run();
  expect(
    await screen.findByText(/利用できるパスキーが見つかりました/),
  ).toBeOnTheScreen();
  expect(screen.getAllByText(/アプリID一致/)).toHaveLength(2);
  expect(pocketApi).toHaveBeenCalledWith(null);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    "/api/auth/passkey/options",
    expect.objectContaining({ method: "POST", body: {} }),
  );
  expect(Passkey.getImmediate).toHaveBeenCalledWith(options);
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  expect(globalThis.fetch).toHaveBeenCalledWith(
    "https://app-site-association.cdn-apple.com/a/v1/" + rpId,
    expect.objectContaining({ credentials: "omit", redirect: "error" }),
  );
});

test.each([{ rpId: "example.com" }, { userVerification: "preferred" }])(
  "rejects mismatched options %p",
  async (override) => {
    request.mockResolvedValue({ options: { ...options, ...override } });
    await run();
    expect(await screen.findByText(/確認を中止しました/)).toBeOnTheScreen();
    expect(Passkey.getImmediate).not.toHaveBeenCalled();
  },
);

test.each<[string, RegExp]>([
  ["NoCredentials", /すぐに使えるパスキーは見つかりません/],
  ["BadConfiguration", /P01/],
])(
  "distinguishes %s without displaying native details",
  async (error, expected) => {
    jest
      .mocked(Passkey.getImmediate)
      .mockRejectedValue({ error, message: "private data" });
    await run();
    expect(await screen.findByText(expected)).toBeOnTheScreen();
    expect(screen.queryByText(/private data/)).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  },
);

test.each([
  { POCKET_IPHONE_PILOT: "0" },
  { POCKET_IPHONE_PILOT: "0", POCKET_RP_DOMAIN: "" },
  { POCKET_PILOT_CDN_HOST: "" },
  { POCKET_PILOT_CDN_HOST: "different.example.test" },
])("requires an explicit pilot CDN allowlist match %p", async (env) => {
  Constants.expoConfig = build(env);
  expect(Constants.expoConfig.extra?.pilotPasskeyCheck).toBeUndefined();
  await render(<PasskeyCheck />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(globalThis.fetch).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

test.each([
  {
    POCKET_RP_DOMAIN: "pilot.example.test/path",
    EXPO_PUBLIC_API_URL: "https://pilot.example.test/path",
  },
  { EXPO_PUBLIC_API_URL: "http://" + rpId },
  { EXPO_PUBLIC_API_URL: "https://different.example.test" },
  { POCKET_APPLE_TEAM_ID: "bad" },
  { POCKET_IOS_BUNDLE_ID: "not a bundle ID" },
  { POCKET_APNS_ENVIRONMENT: "unknown" },
])("rejects invalid pilot settings %p", (env) => {
  expect(() => build(env)).toThrow();
});

test("never sends a company hostname to the CDN", async () => {
  process.env.EXPO_PUBLIC_API_URL = "https://example.test";
  await render(<PasskeyCheck />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

test("keeps a failure in the Apple fetch separate from a native refusal", async () => {
  jest
    .mocked(globalThis.fetch)
    .mockResolvedValueOnce({
      status: 200,
      json: async () => ({ webcredentials: { apps: [] } }),
    } as Response)
    .mockRejectedValueOnce(new Error("private network details"));
  jest.mocked(Passkey.getImmediate).mockRejectedValue({
    error: "RequestFailed",
    message: "PIPO4:AS1004.SW-6754:D",
  });
  await run();
  expect(await screen.findByText(/P01-D.*AS1004.SW-6754-D/)).toBeOnTheScreen();
  expect(screen.queryByText(/1Password/)).toBeNull();
  expect(screen.getByText(/Azure.*アプリID不一致/)).toBeOnTheScreen();
  expect(screen.getByText(/Apple CDN.*取得できません/)).toBeOnTheScreen();
  expect(screen.queryByText(/private network/)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

test("AS1004-R suggests checking the password manager without asserting a domain mismatch", async () => {
  jest.mocked(Passkey.getImmediate).mockRejectedValue({
    error: "RequestFailed",
    message: "PIPO4:AS1004:R",
  });
  await run();
  expect(
    await screen.findByText(/1Password.*ロックを解除.*P01-R.*AS1004-R/),
  ).toBeOnTheScreen();
  expect(screen.getAllByText(/アプリID一致/)).toHaveLength(2);
  expect(screen.queryByText(/ドメインの設定|接続先が一致しません/)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});
