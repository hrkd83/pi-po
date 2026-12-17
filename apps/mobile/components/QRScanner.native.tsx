import React, { useEffect, useRef, useState } from "react";
import { colors } from "@pocket/design-tokens";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
export type ScannerProps = {
  visible: boolean;
  onScan: (value: string) => void;
  onClose: () => void;
};
export default function QRScanner({ visible, onScan, onClose }: ScannerProps) {
  const { t } = useTranslation();
  const [permission, requestPermission, getPermission] = useCameraPermissions({
    get: false,
  });
  const [error, setError] = useState("");
  const read = useRef(false);
  useEffect(() => {
    if (!visible) return;
    read.current = false;
    let active = true;
    function checkPermission() {
      void getPermission().then(
        () => {
          if (active) setError("");
        },
        () => {
          if (active) setError(t("scanner.unavailable"));
        },
      );
    }
    checkPermission();
    const focus = AppState.addEventListener("change", (state) => {
      if (state === "active") checkPermission();
    });
    return () => {
      active = false;
      focus.remove();
    };
  }, [visible, getPermission, t]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.screen}>
        <View style={s.header}>
          <Text style={s.title}>{t("auth.scan")}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("scanner.close")}
            onPress={onClose}
            style={s.close}
          >
            <Text style={s.closeText}>{t("common.close")}</Text>
          </Pressable>
        </View>
        <View style={s.preview}>
          {!permission && error ? (
            <Text accessibilityRole="alert" style={s.text}>
              {error}
            </Text>
          ) : !permission ? (
            <ActivityIndicator color="#fff" />
          ) : !permission.granted ? (
            <View style={s.permission}>
              <Text style={s.text}>{t("scanner.permission")}</Text>
              <Pressable
                accessibilityRole="button"
                style={s.button}
                onPress={() => {
                  const action = permission.canAskAgain
                    ? requestPermission()
                    : Linking.openSettings();
                  void action.catch(() =>
                    setError(t("scanner.permissionError")),
                  );
                }}
              >
                <Text style={s.buttonText}>
                  {permission.canAskAgain
                    ? t("scanner.allow")
                    : t("notifications.openSettings")}
                </Text>
              </Pressable>
              {!!error && (
                <Text accessibilityRole="alert" style={s.error}>
                  {error}
                </Text>
              )}
            </View>
          ) : visible && !error ? (
            <>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={({ data }) => {
                  if (!read.current) {
                    read.current = true;
                    onScan(data);
                  }
                }}
                onMountError={() => setError(t("scanner.unavailable"))}
              />
              <View pointerEvents="none" style={s.frame} />
            </>
          ) : (
            <View style={s.permission}>
              <Text style={s.text}>{t("scanner.manual")}</Text>
              <Text style={s.error}>{error}</Text>
            </View>
          )}
        </View>
        <Text style={s.hint}>{t("scanner.hint")}</Text>
      </SafeAreaView>
    </Modal>
  );
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ink },
  header: {
    minHeight: 70,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 22,
  },
  title: { color: "#fff", fontSize: 17, fontWeight: "700" },
  close: { padding: 10 },
  closeText: { color: "#d7deff", fontSize: 13 },
  preview: { flex: 1, alignItems: "center", justifyContent: "center" },
  frame: {
    width: 240,
    height: 240,
    borderColor: "#fff",
    borderWidth: 2,
    borderRadius: 25,
  },
  permission: { padding: 30, gap: 25, alignItems: "center" },
  text: { color: "#fff", fontSize: 14, lineHeight: 26, textAlign: "center" },
  button: {
    paddingHorizontal: 22,
    paddingVertical: 15,
    backgroundColor: colors.brand,
    borderRadius: 10,
  },
  buttonText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  hint: {
    color: "#d7deff",
    fontSize: 14,
    lineHeight: 24,
    textAlign: "center",
    padding: 28,
  },
  error: { color: "#d9a995", fontSize: 13 },
});
