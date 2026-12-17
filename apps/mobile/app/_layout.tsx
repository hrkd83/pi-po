import { useEffect } from "react";
import { Slot, useRouter } from "expo-router";
import * as Linking from "expo-linking";
import * as Network from "expo-network";
import { AppState, Platform } from "react-native";
import {
  focusManager,
  onlineManager,
  QueryClientProvider,
} from "@tanstack/react-query";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { colors } from "@pocket/design-tokens";
import "../lib/i18n";
import { CaptureProtectionProvider } from "../lib/capture-protection";
import { extractEnrollmentCode } from "../lib/links";
import { observeNotificationLinks } from "../lib/notifications";
import { usePushRegistration } from "../lib/push";
import { queryClient, restoreToken, useSession } from "../lib/session";

export default function RootLayout() {
  const router = useRouter();
  usePushRegistration();
  useEffect(() => {
    void restoreToken();
    if (Platform.OS === "web") return;
    const nativeFocus = AppState.addEventListener("change", (state) =>
      focusManager.setFocused(state === "active"),
    );
    onlineManager.setEventListener((setOnline) => {
      let active = true;
      let updated = false;
      const network = Network.addNetworkStateListener((state) => {
        updated = true;
        if (state.isConnected !== undefined) setOnline(state.isConnected);
      });
      void Network.getNetworkStateAsync()
        .then((state) => {
          if (active && !updated && state.isConnected !== undefined)
            setOnline(state.isConnected);
        })
        .catch(() => {});
      return () => {
        active = false;
        network.remove();
      };
    });
    return () => {
      nativeFocus.remove();
      focusManager.setFocused(undefined);
      onlineManager.setEventListener(() => undefined);
    };
  }, []);

  useEffect(() => {
    let active = true;
    function openIfEnrollment(url: string) {
      const enrollmentCode = extractEnrollmentCode(url);
      if (!active || !enrollmentCode) return;
      useSession.getState().setEnrollmentCode(enrollmentCode);
      router.replace("/enroll");
    }
    const nativeLink = Linking.addEventListener("url", ({ url }) =>
      openIfEnrollment(url),
    );
    if (Platform.OS === "web") openIfEnrollment(window.location.href);
    else
      void Linking.getInitialURL()
        .then((url) => {
          if (url) openIfEnrollment(url);
        })
        .catch(() => {});
    const hashChange = () => openIfEnrollment(window.location.href);
    if (Platform.OS === "web")
      window.addEventListener("hashchange", hashChange);
    const stopNotifications = observeNotificationLinks((destination) =>
      router.push(destination),
    );
    return () => {
      active = false;
      nativeLink.remove();
      stopNotifications();
      if (Platform.OS === "web")
        window.removeEventListener("hashchange", hashChange);
    };
  }, [router]);

  return (
    <SafeAreaProvider>
      <SafeAreaView
        style={{ flex: 1, backgroundColor: colors.surface }}
        edges={["top", "left", "right", "bottom"]}
      >
        <QueryClientProvider client={queryClient}>
          <CaptureProtectionProvider>
            <Slot />
          </CaptureProtectionProvider>
        </QueryClientProvider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
