import { colors } from "@pocket/design-tokens";
import { type ReactNode, useEffect } from "react";
import {
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useTranslation } from "react-i18next";

// Keep employee data in the same protected native window, including overlays.
export function Sheet({
  title,
  close,
  children,
  closeIcon,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  closeIcon: ReactNode;
}) {
  const { t } = useTranslation();
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => listener.remove();
  }, [close]);

  const body = (
    <KeyboardAvoidingView
      accessibilityViewIsModal
      style={s.backdrop}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={s.sheet}>
        <View style={s.header}>
          <Text accessibilityRole="header" style={s.title}>
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.close")}
            onPress={close}
            style={s.close}
          >
            {closeIcon}
          </Pressable>
        </View>
        <ScrollView
          style={{ flexShrink: 1 }}
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
  return Platform.OS === "web" ? (
    <Modal visible animationType="fade" transparent onRequestClose={close}>
      {body}
    </Modal>
  ) : (
    body
  );
}
const s = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    padding: 14,
    backgroundColor: "rgba(14,21,49,0.43)",
  },
  sheet: {
    backgroundColor: colors.surface,
    width: "100%",
    maxWidth: 480,
    maxHeight: "94%",
    borderRadius: 23,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 9,
    paddingVertical: 14,
    paddingLeft: 22,
    paddingRight: 14,
  },
  title: {
    fontSize: 20,
    lineHeight: 29,
    fontWeight: "800",
    flexShrink: 1,
    color: colors.ink,
  },
  close: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: colors.background,
  },
  content: { padding: 22, paddingTop: 6 },
});
