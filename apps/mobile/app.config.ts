import type { ConfigContext, ExpoConfig } from "expo/config";

// A dedicated iPhone pilot has a separate App ID and passkey relying party.
export default ({ config }: ConfigContext): ExpoConfig => {
  const pilot = process.env.POCKET_IPHONE_PILOT === "1";
  const raw = process.env.POCKET_RP_DOMAIN?.trim();
  const extra = { ...config.extra };
  // Never inherit a diagnostic target from app.json or an earlier build.
  delete extra.pilotPasskeyCheck;
  const bundleIdentifier = process.env.POCKET_IOS_BUNDLE_ID;
  const appleTeamId = process.env.POCKET_APPLE_TEAM_ID;
  const apns = process.env.POCKET_APNS_ENVIRONMENT;
  if (pilot) {
    if (
      !raw ||
      raw.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(raw) ||
      process.env.EXPO_PUBLIC_API_URL !== "https://" + raw
    )
      throw new Error(
        "The iPhone pilot requires its own HTTPS API and RP domain.",
      );
    if (!appleTeamId || !/^[A-Z0-9]{10}$/.test(appleTeamId))
      throw new Error("Set POCKET_APPLE_TEAM_ID for the iPhone pilot.");
    if (
      !bundleIdentifier ||
      bundleIdentifier.length > 255 ||
      !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(bundleIdentifier)
    )
      throw new Error("Set POCKET_IOS_BUNDLE_ID for the iPhone pilot.");
    if (apns !== "sandbox" && apns !== "production")
      throw new Error("Set POCKET_APNS_ENVIRONMENT to sandbox or production.");
    // Only this explicit opt-in allows the app to query Apple's CDN.
    if (process.env.POCKET_PILOT_CDN_HOST === raw) {
      extra.pilotPasskeyCheck = {
        host: raw,
        appId: `${appleTeamId}.${bundleIdentifier}`,
      };
    }
  }
  if (!raw) return { ...config, extra } as ExpoConfig;
  const domain = raw.replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (!/^[a-z0-9.-]+$/i.test(domain))
    throw new Error(
      "POCKET_RP_DOMAIN must be a hostname, e.g. pocket.example.jp",
    );
  return {
    ...config,
    extra,
    name: config.name ?? "pi-po",
    slug: config.slug ?? "pocket",
    ios: {
      ...config.ios,
      ...(pilot && {
        bundleIdentifier,
        supportsTablet: false,
        appleTeamId,
        entitlements: {
          ...config.ios?.entitlements,
          "aps-environment":
            apns === "production" ? "production" : "development",
        },
      }),
      associatedDomains: [
        ...new Set([
          ...(config.ios?.associatedDomains ?? []),
          `webcredentials:${domain}`,
          `applinks:${domain}`,
        ]),
      ],
    },
    android: {
      ...config.android,
      intentFilters: [
        ...(config.android?.intentFilters ?? []),
        {
          action: "VIEW",
          autoVerify: true,
          data: [
            { scheme: "https", host: domain, path: "/" },
            { scheme: "https", host: domain, path: "/enroll" },
            { scheme: "https", host: domain, path: "/groups" },
            { scheme: "https", host: domain, pathPrefix: "/notices/" },
            { scheme: "https", host: domain, pathPrefix: "/groups/" },
          ],
          category: ["BROWSABLE", "DEFAULT"],
        },
      ],
    },
  };
};
