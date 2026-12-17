# Source from the repository root before prebuild and Xcode builds.
export POCKET_IPHONE_PILOT=1
export POCKET_RP_DOMAIN="$(sed -n 's/^POCKET_RP_DOMAIN=//p' .env.iphone)"
export POCKET_PILOT_CDN_HOST="$(sed -n 's/^POCKET_PILOT_CDN_HOST=//p' .env.iphone)"
export POCKET_IOS_BUNDLE_ID="$(sed -n 's/^APNS_BUNDLE_ID=//p' .env.iphone)"
export EXPO_PUBLIC_API_URL="https://${POCKET_RP_DOMAIN}"
export EXPO_NO_TELEMETRY=1
export EXPO_NO_DOTENV=1
export POCKET_APPLE_TEAM_ID="$(sed -n 's/^APNS_TEAM_ID=//p' .env.iphone)"
export POCKET_APNS_ENVIRONMENT="$(sed -n 's/^APNS_ENVIRONMENT=//p' .env.iphone)"
