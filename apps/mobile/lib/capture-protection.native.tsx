import { colors, radius, space } from "@pocket/design-tokens";
import {
  allowScreenCaptureAsync,
  preventScreenCaptureAsync,
  enableAppSwitcherProtectionAsync,
  disableAppSwitcherProtectionAsync,
} from "expo-screen-capture";
import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

const captureKey = "pocket-native-root";
let previousOperation = Promise.resolve();

function serializeCaptureOperation(operation: () => Promise<void>) {
  const result = previousOperation.then(operation);
  previousOperation = result.catch(() => {});
  return result;
}

type CaptureStatus = "pending" | "protected" | "failed";
const CaptureContext = createContext<{
  status: CaptureStatus;
  retry: () => void;
} | null>(null);

export function CaptureProtectionProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<CaptureStatus>("pending");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let mounted = true;
    let protectionEnabled = false;
    let switcherEnabled = false;

    void serializeCaptureOperation(async () => {
      if (!mounted) return;
      await preventScreenCaptureAsync(captureKey);
      protectionEnabled = true;
      if (Platform.OS === "ios") {
        await enableAppSwitcherProtectionAsync(1);
        switcherEnabled = true;
      }
    }).then(
      () => {
        if (mounted) setStatus("protected");
      },
      () => {
        if (mounted) setStatus("failed");
      },
    );

    return () => {
      mounted = false;
      // Finish releasing the old root before a replacement root enables its guard.
      void serializeCaptureOperation(async () => {
        try {
          if (switcherEnabled) await disableAppSwitcherProtectionAsync();
        } finally {
          if (protectionEnabled) await allowScreenCaptureAsync(captureKey);
        }
      }).catch(() => {});
    };
  }, [attempt]);

  function retry() {
    setStatus("pending");
    setAttempt((current) => current + 1);
  }

  return (
    <CaptureContext.Provider value={{ status, retry }}>
      {children}
    </CaptureContext.Provider>
  );
}

export function CaptureGuard({ children }: PropsWithChildren) {
  const capture = useContext(CaptureContext);
  const { t } = useTranslation();
  if (capture?.status === "protected") return children;
  const pending = capture?.status === "pending";

  return (
    <View style={styles.container}>
      {pending ? <ActivityIndicator color={colors.brand} /> : null}
      <Text
        accessibilityRole={pending ? "text" : "alert"}
        accessibilityLiveRegion="polite"
        style={styles.label}
      >
        {t(pending ? "capture.checking" : "capture.failed")}
      </Text>
      {capture?.status === "failed" && (
        <Pressable
          accessibilityRole="button"
          onPress={capture.retry}
          style={styles.button}
        >
          <Text style={styles.buttonText}>{t("capture.retry")}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: space.xl,
    gap: space.md,
  },
  label: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 24,
    textAlign: "center",
  },
  button: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: space.lg,
    borderRadius: radius.sm,
    backgroundColor: colors.brand,
  },
  buttonText: { color: colors.surface, fontSize: 14, fontWeight: "600" },
});
