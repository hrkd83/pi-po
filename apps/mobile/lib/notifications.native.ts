import * as Notifications from "expo-notifications";
import { AppState, Platform } from "react-native";
import { notificationDestination } from "./links";
import i18n from "./i18n";
import { keys } from "./queries";
import { pocketApi, queryClient, useSession } from "./session";
import type { Schema } from "./types";
import type { PushStatus } from "./push";
import type { Href } from "expo-router";

const TEST_CHANNEL = "pocket-test";
const DEVICE_PATH = "/api/notifications/device";

export function observePushRegistration(
  token: string,
  update: (status: PushStatus) => void,
) {
  if (Platform.OS !== "ios") return () => {};
  const api = pocketApi(token);
  const controller = new AbortController();
  const { signal } = controller;
  const current = () =>
    !signal.aborted && useSession.getState().token === token;
  let activeRequest = Promise.resolve();
  let registeredToken: string | undefined;
  let registration: PushStatus | undefined;

  // Register the APNs token with this pi-po session. Never request another
  // token from a token listener: getting a token can itself trigger the listener.
  async function synchronize(rotatedToken?: string) {
    if (!current()) return;
    let permission = await Notifications.getPermissionsAsync();
    if (!current()) return;
    if (!permission.granted && permission.canAskAgain && !rotatedToken)
      permission = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowSound: true, allowBadge: false },
      });
    if (!current()) return;
    if (
      !permission.granted &&
      permission.ios?.status !==
        Notifications.IosAuthorizationStatus.PROVISIONAL
    ) {
      if (registration !== "denied") {
        await api.request(DEVICE_PATH, { method: "DELETE", signal });
        if (!current()) return;
        registration = "denied";
        registeredToken = undefined;
        update("denied");
      }
      return;
    }
    const apns =
      rotatedToken ?? (await Notifications.getDevicePushTokenAsync()).data;
    if (!current() || (rotatedToken && apns === registeredToken)) return;
    if (typeof apns !== "string" || !apns)
      throw new Error("Missing APNs token");
    const result = await api.request<Schema["PushRegistration"]>(DEVICE_PATH, {
      method: "POST",
      body: { platform: "ios", token: apns } satisfies Schema["PushDevice"],
      signal,
    });
    if (!current()) return;
    registeredToken = apns;
    registration = result.configured ? "registered" : "unconfigured";
    update(registration);
  }

  function enqueue(rotatedToken?: string) {
    activeRequest = activeRequest
      .then(() => synchronize(rotatedToken))
      .catch(() => {
        if (current()) update("failed");
      });
  }

  const rotations = Notifications.addPushTokenListener((device) => {
    if (device.type === "ios" && device.data) enqueue(device.data);
  });
  const focus = AppState.addEventListener("change", (state) => {
    if (state === "active") enqueue();
  });
  if (AppState.currentState === "active") enqueue();

  return () => {
    controller.abort();
    rotations.remove();
    focus.remove();
  };
}

function refresh(notification: Notifications.Notification) {
  const destination = notificationDestination(
    notification.request.content.data ?? {},
  );
  const { user, revision } = useSession.getState();
  if (user && destination && typeof destination === "object") {
    if (destination.pathname === "/notices/[id]") {
      void queryClient.invalidateQueries({ queryKey: keys.notices(revision) });
    } else if (destination.pathname === "/groups/[id]") {
      void queryClient.invalidateQueries({ queryKey: keys.groups(revision) });
      const id = destination.params?.id;
      if (typeof id === "string")
        void queryClient.invalidateQueries({
          queryKey: keys.recent(revision, id),
        });
    }
  }
  return destination;
}

export function observeNotificationLinks(open: (destination: Href) => void) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  let lastId: string | undefined;
  const route = (response: Notifications.NotificationResponse) => {
    const notification = response.notification;
    Notifications.clearLastNotificationResponse();
    if (lastId === notification.request.identifier) return;
    lastId = notification.request.identifier;
    const destination = refresh(notification);
    if (destination) open(destination);
  };
  const received = Notifications.addNotificationReceivedListener(refresh);
  const subscription =
    Notifications.addNotificationResponseReceivedListener(route);
  const missed = Notifications.getLastNotificationResponse();
  if (missed) route(missed);
  return () => {
    received.remove();
    subscription.remove();
  };
}

export async function removeDeviceNotifications() {
  // Stop native delivery too if a network interruption prevents server logout.
  await Promise.allSettled([
    Notifications.dismissAllNotificationsAsync(),
    ...(Platform.OS === "ios"
      ? [Notifications.unregisterForNotificationsAsync()]
      : []),
  ]);
}

export async function sendLocalNotification() {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(TEST_CHANNEL, {
      name: i18n.t("notifications.testTitle"),
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  let permissions = await Notifications.getPermissionsAsync();
  if (!permissions.granted && permissions.canAskAgain)
    permissions = await Notifications.requestPermissionsAsync();
  if (!permissions.granted) throw new Error(i18n.t("notifications.denied"));
  await Notifications.scheduleNotificationAsync({
    content: {
      title: i18n.t("notifications.testTitle"),
      body: i18n.t("notifications.testBody"),
      data: { kind: "test" },
    },
    trigger: Platform.OS === "android" ? { channelId: TEST_CHANNEL } : null,
  });
}
