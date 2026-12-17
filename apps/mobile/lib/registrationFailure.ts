// Accept only the finite set of source tags emitted by the iOS dependency patch.
// The native message and error metadata can contain employee identifiers.
const diagnosticPattern =
  /^PIPO4:((?:AS|WA|AC|AK|SW|WK|LA|OS|URL|NS|X)-?\d{1,10}(?:\.(?:AS|WA|AC|AK|SW|WK|LA|OS|URL|NS|X)-?\d{1,10})?):([DRN])$/;

function details(reason: unknown) {
  const code =
    reason && typeof reason === "object" && "error" in reason
      ? reason.error
      : "";
  const message =
    reason &&
    typeof reason === "object" &&
    "message" in reason &&
    typeof reason.message === "string"
      ? reason.message
      : "";
  const match = diagnosticPattern.exec(message);
  return { code, message, source: match?.[1], evidence: match?.[2] };
}

export function passkeyDiagnostic(reason: unknown) {
  const { source, evidence } = details(reason);
  return source ? `${source}-${evidence}` : "";
}

export function registrationFailure(reason: unknown) {
  const { code, message, evidence, source } = details(reason);
  if (code === "UnexpectedRpId") return "auth.registrationMismatch";
  if (
    evidence === "D" ||
    /not associated with|rp id cannot be validated/i.test(message)
  ) {
    return "auth.registrationDomain";
  }
  if (evidence === "R" || /associated domains|webcredentials/i.test(message))
    return "auth.registrationAssociation";
  if (code === "BadConfiguration") return "auth.registrationConfiguration";
  if (source?.split(".")[0] === "AS1010") return "auth.registrationStorage";
  if (source?.split(".")[0] === "AS1005")
    return "auth.registrationPresentation";
  switch (code) {
    case "InvalidUserId":
    case "InvalidChallenge":
      return "auth.registrationRequest";
    case "NotSupported":
      return "auth.passkeyError";
    case "UserCancelled":
    case "Interrupted":
    case "Aborted":
      return "auth.registrationInterrupted";
    case "TimedOut":
      return "auth.registrationTimedOut";
    case "CredentialAlreadyExists":
      return "auth.registrationExists";
    case "NoCreateOption":
    case "NoCredentials":
    case "E2eeUnavailable":
      return "auth.registrationStorage";
    case "RequestFailed":
      return "auth.registrationProvider";
    default:
      return "auth.registrationUnknown";
  }
}

export function isConfigurationFailure(
  key: ReturnType<typeof registrationFailure>,
) {
  return (
    key === "auth.registrationMismatch" ||
    key === "auth.registrationDomain" ||
    key === "auth.registrationAssociation" ||
    key === "auth.registrationConfiguration"
  );
}
