import { passkeyDiagnostic, registrationFailure } from "./registrationFailure";

it.each([
  [
    "BadConfiguration",
    "PIPO4:X4004:N",
    "auth.registrationConfiguration",
    "X4004-N",
  ],
  [
    "RequestFailed",
    "PIPO4:AS1004.SW-67671:D",
    "auth.registrationDomain",
    "AS1004.SW-67671-D",
  ],
  [
    "RequestFailed",
    "PIPO4:AS1004:R",
    "auth.registrationAssociation",
    "AS1004-R",
  ],
  [
    "NoCredentials",
    "PIPO4:AS1005:N",
    "auth.registrationPresentation",
    "AS1005-N",
  ],
  ["UnknownError", "PIPO4:AS1010:N", "auth.registrationStorage", "AS1010-N"],
  ["UnexpectedRpId", "", "auth.registrationMismatch", ""],
  [
    "RequestFailed",
    "app XYZ not associated with domain sub.example.invalid",
    "auth.registrationDomain",
    "",
  ],
])(
  "separates %s (%s) without returning the raw message",
  (error, message, expected, diagnostic) => {
    const reason = { error, message };
    expect(registrationFailure(reason)).toBe(expected);
    expect(passkeyDiagnostic(reason)).toBe(diagnostic);
  },
);
it.each([
  "PIPO4:AS1004:N extra",
  "PIPO4:user1004:N",
  "PIPO4:AS1004:N\nuser",
  "PIPO4:AS1004.X1.L1:R",
  "123456",
  null,
  {},
])("never exposes arbitrary content", (message) => {
  expect(passkeyDiagnostic({ message })).toBe("");
});
