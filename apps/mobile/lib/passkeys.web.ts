import i18n from "./i18n";

function bytes(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

function encoded(value: ArrayBuffer | null) {
  if (!value) return null;
  return btoa(String.fromCharCode(...new Uint8Array(value)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

function serialize(credential: Credential | null) {
  if (!(credential instanceof PublicKeyCredential))
    throw new Error(i18n.t("auth.notAllowed"));
  if (typeof credential.toJSON === "function")
    return credential.toJSON() as Record<string, unknown>;
  const response = credential.response;
  let result: Record<string, unknown> = {
    clientDataJSON: encoded(response.clientDataJSON),
  };
  if ("attestationObject" in response) {
    const attestation = response as AuthenticatorAttestationResponse;
    result = {
      ...result,
      attestationObject: encoded(attestation.attestationObject),
      transports: attestation.getTransports?.() ?? [],
    };
  } else if ("authenticatorData" in response) {
    const assertion = response as AuthenticatorAssertionResponse;
    result = {
      ...result,
      authenticatorData: encoded(assertion.authenticatorData),
      signature: encoded(assertion.signature),
      userHandle: encoded(assertion.userHandle),
    };
  }
  return {
    id: credential.id,
    rawId: encoded(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment,
    clientExtensionResults: credential.getClientExtensionResults(),
    response: result,
  };
}

function descriptor(
  credential: PublicKeyCredentialDescriptorJSON,
): PublicKeyCredentialDescriptor {
  return {
    ...credential,
    type: "public-key",
    id: bytes(credential.id),
    transports: credential.transports as AuthenticatorTransport[] | undefined,
  };
}

export async function authenticate(
  options: PublicKeyCredentialRequestOptionsJSON,
) {
  if (
    !globalThis.navigator?.credentials ||
    typeof PublicKeyCredential === "undefined"
  )
    throw new Error(i18n.t("auth.unsupported"));
  const publicKey =
    typeof PublicKeyCredential.parseRequestOptionsFromJSON === "function"
      ? PublicKeyCredential.parseRequestOptionsFromJSON(options)
      : ({
          ...options,
          challenge: bytes(options.challenge),
          allowCredentials: options.allowCredentials?.map(descriptor),
        } as PublicKeyCredentialRequestOptions);
  return serialize(await navigator.credentials.get({ publicKey }));
}

export async function register(
  options: PublicKeyCredentialCreationOptionsJSON,
) {
  if (
    !globalThis.navigator?.credentials ||
    typeof PublicKeyCredential === "undefined"
  )
    throw new Error(i18n.t("auth.unsupported"));
  const publicKey =
    typeof PublicKeyCredential.parseCreationOptionsFromJSON === "function"
      ? PublicKeyCredential.parseCreationOptionsFromJSON(options)
      : ({
          ...options,
          challenge: bytes(options.challenge),
          user: { ...options.user, id: bytes(options.user.id) },
          excludeCredentials: options.excludeCredentials?.map(descriptor),
        } as PublicKeyCredentialCreationOptions);
  return serialize(await navigator.credentials.create({ publicKey }));
}
