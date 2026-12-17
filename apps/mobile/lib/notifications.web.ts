import type { Href } from "expo-router";

export function observeNotificationLinks(
  ..._args: [open: (destination: Href) => void]
) {
  void _args;
  return () => {};
}

export async function removeDeviceNotifications() {}

export async function sendLocalNotification() {}

export function observePushRegistration(
  ..._args: [
    token: string,
    update: (status: import("./push").PushStatus) => void,
  ]
) {
  void _args;
  return () => {};
}
