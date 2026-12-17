import * as Notifications from "expo-notifications";
import { waitFor } from "@testing-library/react-native";
import { AppState } from "react-native";
import {
  observePushRegistration,
  observeNotificationLinks,
  removeDeviceNotifications,
} from "./notifications.native";
import { keys } from "./queries";
import { pocketApi, queryClient, useSession } from "./session";

jest.mock("./i18n", () => ({ t: (key: string) => key }));
jest.mock("./session", () => ({
  pocketApi: jest.fn(),
  queryClient: { invalidateQueries: jest.fn() },
  useSession: { getState: jest.fn() },
}));
jest.mock("expo-notifications", () => ({
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  getDevicePushTokenAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({
    remove: jest.fn(),
  })),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  setNotificationHandler: jest.fn(),
  clearLastNotificationResponse: jest.fn(),
  getLastNotificationResponse: jest.fn(),
  dismissAllNotificationsAsync: jest.fn(),
  unregisterForNotificationsAsync: jest.fn(),
}));

const request = jest.fn();
const session = { token: "session", user: { id: "user" }, revision: 7 };
const permission = (granted: boolean, canAskAgain = false) =>
  ({ granted, canAskAgain }) as Notifications.NotificationPermissionsStatus;
const token = "ab".repeat(32);
const alertId = "00000000-0000-4000-8000-000000000001";
const groupId = "00000000-0000-4000-8000-000000000002";
const originalState = AppState.currentState;

beforeEach(() => {
  jest.clearAllMocks();
  AppState.currentState = "active";
  jest
    .spyOn(AppState, "addEventListener")
    .mockReturnValue({ remove: jest.fn() });
  jest
    .mocked(useSession.getState)
    .mockReturnValue(session as ReturnType<typeof useSession.getState>);
  jest
    .mocked(pocketApi)
    .mockReturnValue({ request } as unknown as ReturnType<typeof pocketApi>);
  jest
    .mocked(Notifications.getPermissionsAsync)
    .mockResolvedValue(permission(true));
  jest
    .mocked(Notifications.getDevicePushTokenAsync)
    .mockResolvedValue({ type: "ios", data: token });
  request.mockResolvedValue({ ok: true, configured: true });
});
afterEach(() => {
  AppState.currentState = originalState;
  jest.restoreAllMocks();
});

test("registers Apple's device token, handles rotation once and stops delivery on permission revocation", async () => {
  jest
    .mocked(Notifications.getPermissionsAsync)
    .mockResolvedValueOnce(permission(false, true));
  jest
    .mocked(Notifications.requestPermissionsAsync)
    .mockResolvedValueOnce(permission(true));
  const update = jest.fn();
  const stop = observePushRegistration(session.token, update);
  await waitFor(() => expect(update).toHaveBeenCalledWith("registered"));
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(pocketApi).toHaveBeenCalledWith(session.token);
  expect(request).toHaveBeenCalledWith(
    "/api/notifications/device",
    expect.objectContaining({
      method: "POST",
      body: { platform: "ios", token },
    }),
  );
  const [rotate] = jest.mocked(Notifications.addPushTokenListener).mock
    .calls[0];
  rotate({ type: "ios", data: token });
  const nextToken = "cd".repeat(32);
  rotate({ type: "ios", data: nextToken });
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(request).toHaveBeenLastCalledWith(
    "/api/notifications/device",
    expect.objectContaining({
      method: "POST",
      body: { platform: "ios", token: nextToken },
    }),
  );
  expect(Notifications.getDevicePushTokenAsync).toHaveBeenCalledTimes(1);

  jest
    .mocked(Notifications.getPermissionsAsync)
    .mockResolvedValue(permission(false));
  const [, focus] = jest.mocked(AppState.addEventListener).mock.calls[0];
  focus("active");
  await waitFor(() => expect(update).toHaveBeenCalledWith("denied"));
  expect(request).toHaveBeenLastCalledWith(
    "/api/notifications/device",
    expect.objectContaining({
      method: "DELETE",
    }),
  );
  stop();
  expect(request.mock.calls[0][1].signal.aborted).toBe(true);
});

test("distinguishes registration from readiness to send and cancels a stale session", async () => {
  request.mockResolvedValueOnce({ ok: true, configured: false });
  const update = jest.fn();
  const stop = observePushRegistration(session.token, update);
  await waitFor(() => expect(update).toHaveBeenCalledWith("unconfigured"));
  jest
    .mocked(useSession.getState)
    .mockReturnValue({ ...session, token: "other" } as ReturnType<
      typeof useSession.getState
    >);
  const [rotate] = jest.mocked(Notifications.addPushTokenListener).mock
    .calls[0];
  rotate({ type: "ios", data: "cd".repeat(32) });
  await Promise.resolve();
  stop();
  expect(request).toHaveBeenCalledTimes(1);
  await removeDeviceNotifications();
  expect(Notifications.unregisterForNotificationsAsync).toHaveBeenCalledTimes(
    1,
  );
  expect(Notifications.dismissAllNotificationsAsync).toHaveBeenCalledTimes(1);
});

test("opens a cold-start tap once, refreshes foreground chat, and opens chat only on tap", () => {
  function response(
    identifier: string,
    data: Record<string, string>,
  ): Notifications.NotificationResponse {
    return {
      actionIdentifier: "default",
      notification: {
        date: 123456,
        request: {
          identifier,
          trigger: null,
          content: {
            title: "pi-po",
            body: null,
            subtitle: null,
            data,
            categoryIdentifier: null,
            sound: null,
            launchImageName: null,
            badge: null,
            attachments: [],
            threadIdentifier: null,
          },
        },
      },
    };
  }
  const notice = response("incident", { kind: "alert", alertId });
  const chat = response("message", { kind: "chat", groupId });
  jest
    .mocked(Notifications.getLastNotificationResponse)
    .mockReturnValueOnce(notice);
  const open = jest.fn();
  const stop = observeNotificationLinks(open);
  const [tap] = jest.mocked(
    Notifications.addNotificationResponseReceivedListener,
  ).mock.calls[0];
  const [receive] = jest.mocked(Notifications.addNotificationReceivedListener)
    .mock.calls[0];
  tap(notice);
  expect(open).toHaveBeenCalledWith({
    pathname: "/notices/[id]",
    params: { id: alertId },
  });
  expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
    queryKey: keys.notices(session.revision),
  });
  receive(chat.notification);
  expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
    queryKey: keys.groups(session.revision),
  });
  expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
    queryKey: keys.recent(session.revision, groupId),
  });
  expect(open).toHaveBeenCalledTimes(1);
  tap(chat);
  expect(open).toHaveBeenLastCalledWith({
    pathname: "/groups/[id]",
    params: { id: groupId },
  });
  expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
  stop();
});
