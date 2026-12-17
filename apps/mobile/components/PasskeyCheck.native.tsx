import { colors } from "@pocket/design-tokens";
import Constants from "expo-constants";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Passkey, type PasskeyGetRequest } from "react-native-passkey";
import {
  passkeyDiagnostic,
  registrationFailure,
} from "../lib/registrationFailure";
import { pocketApi } from "../lib/session";

async function association(url: string, appId: string, signal: AbortSignal) {
  try {
    const response = await fetch(url, {
      signal,
      credentials: "omit",
      redirect: "error",
      headers: { "Cache-Control": "no-cache", Accept: "application/json" },
    });
    if (response.status !== 200 || (response.url && response.url !== url))
      return "auth.checkUnavailable";
    const data = await response.json();
    const apps = data?.webcredentials?.apps;
    return Array.isArray(apps) && apps.includes(appId)
      ? "auth.checkMatches"
      : "auth.checkDiffers";
  } catch {
    return "auth.checkUnavailable";
  }
}

type Result = { device: string; azure: string; apple: string };

export function PasskeyCheck({
  disabled,
  onBusyChange,
}: {
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      running.current?.abort();
      onBusyChange?.(false);
      running.current = null;
    },
    [onBusyChange],
  );

  const pilot = Constants.expoConfig?.extra?.pilotPasskeyCheck;
  const host: unknown = pilot?.host;
  const appId: unknown = pilot?.appId;
  if (
    Platform.OS !== "ios" ||
    typeof host !== "string" ||
    !/^[a-z0-9.-]+$/.test(host) ||
    typeof appId !== "string" ||
    !appId ||
    process.env.EXPO_PUBLIC_API_URL !== "https://" + host
  )
    return null;
  const origin = "https://" + host;

  async function checkDevice(signal: AbortSignal) {
    const response = await pocketApi(null)
      .request<{ options: PasskeyGetRequest }>("/api/auth/passkey/options", {
        method: "POST",
        body: {},
        signal,
      })
      .catch(() => null);
    if (!response || signal.aborted) return t("auth.checkApiFailed");
    const { options } = response;
    if (options?.rpId !== host || options.userVerification !== "required")
      return t("auth.checkMismatch");
    try {
      // Discard the assertion locally. No verify, enrollment or session call.
      await Passkey.getImmediate(options);
      return t("auth.checkFound");
    } catch (reason) {
      const category = registrationFailure(reason);
      const absent =
        category === "auth.registrationStorage" &&
        reason &&
        typeof reason === "object" &&
        "error" in reason &&
        reason.error === "NoCredentials";
      return [
        t(absent ? "auth.checkMissing" : category),
        passkeyDiagnostic(reason),
      ]
        .filter(Boolean)
        .join(" ");
    }
  }

  const check = async () => {
    if (running.current || disabled) return;
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    onBusyChange?.(true);
    setResult(undefined);
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const [device, azure, apple] = await Promise.all([
        checkDevice(controller.signal),
        association(
          origin + "/.well-known/apple-app-site-association",
          appId,
          controller.signal,
        ),
        association(
          "https://app-site-association.cdn-apple.com/a/v1/" + host,
          appId,
          controller.signal,
        ),
      ]);
      if (running.current === controller) setResult({ device, azure, apple });
    } finally {
      clearTimeout(timeout);
      if (running.current === controller) {
        running.current = null;
        setBusy(false);
        onBusyChange?.(false);
      }
    }
  };

  return (
    <View style={s.panel}>
      <Pressable
        accessibilityRole="button"
        disabled={busy || disabled}
        accessibilityState={{ busy, disabled: busy || disabled }}
        onPress={() => void check()}
        style={s.button}
      >
        <Text style={s.action}>
          {t(busy ? "auth.checkBusy" : "auth.checkAction")}
        </Text>
      </Pressable>
      <Text style={s.hint}>{t("auth.checkHelp")}</Text>
      {result && (
        <View accessibilityLiveRegion="polite" style={s.results}>
          <Text style={s.device}>{result.device}</Text>
          <Text style={s.line}>
            {t("auth.checkAzure")}　{t(result.azure)}
          </Text>
          <Text style={s.line}>
            {t("auth.checkApple")}　{t(result.apple)}
          </Text>
          <Text style={s.hint}>{t("auth.checkNote")}</Text>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  panel: {
    marginTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 6,
  },
  button: { minHeight: 44, justifyContent: "center", alignItems: "center" },
  action: { color: colors.brand, fontWeight: "700", fontSize: 14 },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 19 },
  results: {
    marginTop: 10,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.background,
    gap: 6,
  },
  device: {
    color: colors.ink,
    fontWeight: "600",
    fontSize: 14,
    lineHeight: 21,
  },
  line: { color: colors.brandDark, fontSize: 13, lineHeight: 19 },
});
