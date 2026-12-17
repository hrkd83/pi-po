import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { getLocales } from "expo-localization";
import { ja } from "./ja";

const deviceLocale = getLocales()[0]?.languageTag;
export const locale = deviceLocale?.startsWith("ja") ? deviceLocale : "ja-JP";

void i18n.use(initReactI18next).init({
  resources: { ja: { translation: ja } },
  lng: locale,
  supportedLngs: ["ja"],
  fallbackLng: "ja",
  nonExplicitSupportedLngs: true,
  interpolation: { escapeValue: false },
  initAsync: false,
  showSupportNotice: false,
});

export default i18n;
