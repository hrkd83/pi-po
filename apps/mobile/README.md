# pi-po employee app

The Expo app runs on iOS and Android. The web build is a preview served by FastAPI at `/`.

From the repository root, run `pnpm install --frozen-lockfile`, then `pnpm --filter @pocket/mobile start`, `typecheck`, `test`, or `build:web`. Start FastAPI separately for a development session. Set `EXPO_PUBLIC_API_URL` to the pi-po HTTPS API origin before bundling a native build. The web preview gets the API origin from its own host when this setting is omitted.

Expo Go does not support this app's native passkey integration. Use an Expo development build (`pnpm --filter @pocket/mobile exec expo run:ios` or `run:android`). Set `POCKET_RP_DOMAIN=pocket.example.jp` to configure iOS Associated Domains and Android App Links. Configure the domain's AASA and Digital Asset Links records on the backend for the chosen signing and app identifiers.

## Routes and session

- `/` is the IT notice feed, `/notices/:id` is notice detail and `/groups/:id` is a conversation.
- `/enroll` displays passkey registration. The existing `/#code=...` QR format opens this route, with the short-lived code held in memory. When the HTTPS API origin is configured, the app accepts registration links from that origin only. After creating the passkey on the phone, compare the pairing code on the PC and phone, confirm the registration on the PC and sign in with the passkey on the phone. Links opened before login show the login screen first, and open the requested content after authentication.
- Native app sessions use Expo SecureStore. The preview uses per-tab session storage. The shared API client sends bearer authorization and omits browser cookies. Logout or an expired/revoked session clears user-specific TanStack Query data.
- Server data refreshes on foregrounding and reconnection. Chat uses a virtualized list and loads older pages by cursor. Group details show the participant list and allow leaving with confirmation. Managers can edit the name and membership. A retry of the same drafted message reuses its request ID.

## Screen capture protection

The iOS and Android builds use `expo-screen-capture` before showing pi-po screens. The app keeps content hidden until protection starts and offers a retry if activation fails. On iPhone the app also enables the app-switcher blur before showing content. Text selection is disabled for displayed notice bodies and chat messages. This applies to the native build on personal devices without company MDM registration. Adding the native module requires a new native build. [Expo SDK 58 ScreenCapture](https://docs.expo.dev/versions/v58.0.0/sdk/screen-capture/)

Physical device verification is pending on both platforms. On each signed test build, open a notice and a chat, then try an OS screenshot and a system recording. Also start recording before opening pi-po and check the saved output for visible pi-po content. Use a personal test device without company MDM so that the result reflects the app's protection.

## Notifications and verification

After login, a signed iPhone build requests notification permission. When granted, it posts the native APNs device token to `/api/notifications/device`. The app synchronizes again on foreground and listens for token rotation. Revoking permission removes the current session's notification destination on foreground. Logout revokes the server session and its notification destination, dismisses notifications and unregisters the iPhone from remote notifications.

The account menu under the avatar shows the iPhone registration status and offers a retry or a shortcut to device settings. A local test on iOS and Android checks only notification permission and display. Remote delivery requires the configured APNs backend and iPhone build. On receipt, `expo-notifications` refreshes relevant data. Tapping the notification opens a notice or conversation for recognized data (`kind: alert` or `alert_reminder` with `alertId`, or `kind: chat` with `groupId`).

Run the Maestro flow with `maestro test apps/mobile/.maestro/employee.yml` on a development device connected to the API with demo mode enabled. Passkey, QR camera and remote notification delivery require signed iOS and Android hardware for verification.
