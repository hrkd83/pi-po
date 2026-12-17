import { Platform } from "react-native";
import { Passkey } from "react-native-passkey";
import { register } from "./passkeys.native";

jest.mock("react-native-passkey", () => ({
  Passkey: { createPlatformKey: jest.fn(), create: jest.fn() },
}));

test("registration uses the iOS platform provider without changing the server challenge", async () => {
  const original = Platform.OS;
  const options = {
    challenge: "challenge",
    rp: { name: "pi-po", id: "example.test" },
    user: { id: "test", name: "test", displayName: "test" },
    pubKeyCredParams: [{ type: "public-key" as const, alg: -7 }],
  };
  try {
    Platform.OS = "ios";
    await register(options);
    expect(Passkey.createPlatformKey).toHaveBeenCalledWith(options);
    expect(Passkey.create).not.toHaveBeenCalled();
    Platform.OS = "android";
    await register(options);
    expect(Passkey.create).toHaveBeenCalledWith(options);
    expect(Passkey.createPlatformKey).toHaveBeenCalledTimes(1);
  } finally {
    Platform.OS = original;
  }
});

test("blocks an unexpected RP on iPhone before calling the passkey provider", async () => {
  const os = Platform.OS;
  const url = process.env.EXPO_PUBLIC_API_URL;
  try {
    Platform.OS = "ios";
    process.env.EXPO_PUBLIC_API_URL = "https://example.test";
    jest.mocked(Passkey.createPlatformKey).mockClear();
    const options = {
      challenge: "test",
      rp: { name: "pi-po", id: "another.example.test" },
      user: { id: "test", name: "test", displayName: "test" },
      pubKeyCredParams: [{ type: "public-key" as const, alg: -7 }],
    };
    await expect(register(options)).rejects.toMatchObject({
      error: "UnexpectedRpId",
    });
    expect(Passkey.createPlatformKey).not.toHaveBeenCalled();
    const valid = { ...options, rp: { ...options.rp, id: "example.test" } };
    await register(valid);
    expect(Passkey.createPlatformKey).toHaveBeenCalledWith(valid);
  } finally {
    Platform.OS = os;
    if (url === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = url;
  }
});
