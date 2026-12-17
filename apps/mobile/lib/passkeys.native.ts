import { Platform } from "react-native";
import {
  Passkey,
  type PasskeyCreateRequest,
  type PasskeyGetRequest,
} from "react-native-passkey";

function checkRpId(id: string | undefined) {
  const api = process.env.EXPO_PUBLIC_API_URL;
  if (Platform.OS !== "ios" || !api) return;
  const url = new URL(api);
  if (url.protocol !== "https:" || !id || id !== url.hostname)
    throw Object.assign(new Error("Unexpected RP ID"), {
      error: "UnexpectedRpId",
    });
}

export async function authenticate(options: PasskeyGetRequest) {
  checkRpId(options.rpId);
  return Passkey.get(options);
}
export async function register(options: PasskeyCreateRequest) {
  checkRpId(options.rp?.id);
  // This flow registers the phone's passkey. On iOS, request only the
  // platform provider instead of presenting an external security key as well.
  return Platform.OS === "ios"
    ? Passkey.createPlatformKey(options)
    : Passkey.create(options);
}
