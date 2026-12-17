// Check committed names before opening their contents, including force-added files.
export function blockedPath(path) {
  const name = path.replaceAll("\\", "/").toLowerCase();
  const parts = name.split("/");
  const file = parts.at(-1);
  if (parts.some((part) => [".local", ".pocket-local", ".azure", ".aws", ".ssh", ".gnupg"].includes(part))) {
    return "private-directory";
  }
  if ((/^\.env(?:$|\.)|\.env$/.test(file) || file === ".envrc") &&
      path !== ".env.example" && path !== ".env.iphone.example") {
    return "environment-file";
  }
  if (/\.(?:p8|p12|pfx|pem|key|cer|crt|csr|certsigningrequest|mobileprovision|provisionprofile|jks|keystore|ipa|apk|aab)$/.test(file) ||
      parts.some((part) => part.endsWith(".xcarchive")) || /^id_(?:rsa|ed25519|ecdsa|dsa)$/.test(file)) {
    return "signing-material";
  }
  if (/^(?:credentials\.json|\.netrc|_netrc|google-services\.json|googleservice-info\.plist)$/.test(file) ||
      /\.(?:local\.bicepparam|parameters\.json|local\.json|tfstate(?:\.backup)?|log)$/.test(file) ||
      (/^infra\/(?:bicep|modules)\//.test(name) && file.endsWith(".json")) ||
      name === "infra/main.json" || (name.startsWith("infra/") && file.endsWith(".snapshot.json")) ||
      (name.startsWith("params/") && file.endsWith(".json") && name !== "params/params.schema.json" && !file.endsWith(".example.json"))) {
    return "environment-artifact";
  }
}

const markers = [
  ["private-key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ["github-token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ["provider-token", /\b(?:sk-(?:(?:proj|svcacct)-)?[A-Za-z0-9_-]{32,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{35})\b/],
  ["jwt", /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
  ["authorization-header", /\b(?:Bearer|Basic)[ \t]+[A-Za-z0-9._~+/-]{16,}={0,2}(?![\w-])/i],
  ["azure-sas", /(?:[?&]|&amp;)sig=[A-Za-z0-9+/%_-]{12,}/i],
  ["local-home", /(?<![\w:/.])(?:[a-z]:[\\/]+(?:users|documents and settings)[\\/]+|\/(?:Users|home)\/)[\p{L}\d._-]+/iu],
  ["storage-credential", /\b(?:AccountKey|SharedAccessKey)\s*=\s*[A-Za-z0-9+/]{24,}={0,2}/i],
  ["internal-host", /\b(?:[a-z\d-]+\.)+(?:corp|internal|lan)(?![\w.-])/i],
  ["credential-url", /\bhttps?:\/\/[A-Za-z0-9._~%+-]+@[a-z\d.-]+/i],
];

// Microsoft publishes this GUID as the built-in AcrPull role ID.
const acrPullId = ["7f951dda", "4ed3", "4680", "a7ca", "43fe172d538d"].join("-");
const guid = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;
const syntheticGuid = /^0{8}-0{4}-(?:0{4}|4000)-(?:0{4}|8000)-0{10}\d{2}$/;
const email = /[\w.%+-]+@([a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,})\b/gi;
const credentialUrl = /\b(?:https?|postgres(?:ql)?|mongodb(?:\+srv)?|rediss?|amqps?|mysql):\/\/([^/\s@:]+):([^@/\s]+)@([a-z\d.-]+)/gi;
const azureHost = /\b[a-z\d-]+(?:\.[a-z\d-]+)*\.(?:azurecontainerapps\.io|azurecr\.io|azurewebsites\.net|onmicrosoft\.com|azure-api\.net|azurefd\.net|database\.windows\.net|postgres\.database\.azure\.com|vault\.azure\.net|(?:blob|file|queue|table)\.core\.windows\.net)\b/gi;
const appleAppId = /\b([A-Z0-9]{10})\.[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+\b/g;

function exampleDomain(domain) {
  return /^(?:localhost|(?:[\w-]+\.)*(?:example\.(?:com|net|org|jp)|test|invalid|example))$/i.test(domain);
}

function riskyUrl(match, path) {
  const [, username, password, host] = match;
  if (/^<[^>]+>$/.test(password) || /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(password)) return false;
  const local = host === "localhost" || host === "127.0.0.1";
  if (path === "compose.yaml" && host === "db" && username === "pocket" && password === "pocket-local") return false;
  if (path === "apps/api/src/pocket/platform/config.py" && local && username === "pocket" && password === "pocket") return false;
  if (path === ".github/workflows/ci.yml" && local && username === "postgres" && password === "pocket-ci-ephemeral") return false;
  return true;
}

// Exact literals already used by the disposable services and test doubles.
const fixturePasswords = new Map([
  ["compose.yaml", new Set(["pocket-local"])],
  [".github/workflows/ci.yml", new Set(["pocket-ci-ephemeral", "pocket-ci-ephemeral-scim-token", "CI-compile-only-Password-123!"])],
  ["apps/api/tests/test_apns.py", new Set(["FA"])],
  ["apps/api/tests/test_entra_credentials.py", new Set(["fixture"])],
  ["apps/api/tests/test_http_contract.py", new Set(["fixture"])],
  ["apps/api/tests/test_pilot.py", new Set(["POCKET_PILOT_RUNTIME_PASSWORD"])],
  ["apps/mobile/lib/notifications.test.ts", new Set(["session", "ab", "other"])],
  ["apps/mobile/screens/PocketScreen.test.tsx", new Set(["issued"])],
]);
const appleFixtures = new Map([
  [".env.iphone.example", ["EXAMPLE123"]],
  ["apps/api/tests/test_apns.py", ["APNSTEST01", "TESTTEAM01"]],
  ["apps/mobile/components/PasskeyCheck.test.tsx", ["ABC123DEF4"]],
]);
const privateAddress = /\b(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}(?:\/\d{1,2})?\b/g;
const publicAddress = /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])/g;
// Published address spaces of the example Bicep templates.
const exampleNetworks = new Map([
  ["infra/bicep/environments/staging.bicepparam", ["10.80.0.0/16","10.80.0.0/24","10.80.1.0/26"]],
  ["infra/bicep/environments/prod.bicepparam", ["10.81.0.0/16","10.81.0.0/24","10.81.1.0/26"]],
  ["infra/bicep/pilot-foundation.bicep", ["10.82.0.0/16","10.82.0.0/24","10.82.1.0/26"]],
  ["infra/bicep/README.md", ["10.82.0.0/24","10.82.1.0/26"]],
]);
const secretKey = /(?:[a-z0-9]+[._-])*(?:password|passwd|secret|token|api[_-]?key|account[_-]?key|access[_-]?key|secret[_-]?value)|clientSecret|accessToken|refreshToken|secretAccessKey/i;
const appleKey = /^(?:(?:POCKET_)?APNS_(?:TEAM|KEY)_ID|POCKET_APPLE_TEAM_ID|appleTeamId|teamId|keyId)$/i;
const hostKey = /^(?:(?:POCKET_)?(?:PUBLIC_HOSTNAME|RP_DOMAIN|PILOT_CDN_HOST|PUBLIC_ORIGIN)|EXPO_PUBLIC_API_URL|WEBAUTHN_RP_ID|publicHostname)$/i;
const keyAlternatives = [secretKey, appleKey, hostKey].map((rule) => rule.source.replace(/^\^|\$$/g, ""));
const assignment = new RegExp(
  "(?<![\\w.-])[\"']?(" + keyAlternatives.join("|") + ")[\"']?[ \\t]*[:=][ \\t]*" +
  "(?:\"([^\"\\r\\n]*)\"|'([^'\\r\\n]*)'|(\\$\\{\\{[^}]*\\}\\}|\\$\\{[^}]*\\}|[^\\s,;}\\])#]+))",
  "gi",
);

function fieldRule(line, path) {
  for (const m of line.matchAll(assignment)) {
    const key = m[1];
    const value = m[2] ?? m[3] ?? m[4];
    if (appleKey.test(key) && /^[A-Z0-9]{10}$/.test(value)) {
      if (!appleFixtures.get(path)?.includes(value)) return "apple-identifier";
    }
    if (hostKey.test(key)) {
      const hostname = /^(?:https?:\/\/)?([a-z\d-]+(?:\.[a-z\d-]+)+)(?::\d+)?\/?$/i.exec(value)?.[1];
      if (hostname && !exampleDomain(hostname) && !/^(?:127\.0\.0\.1|0\.0\.0\.0)$/.test(hostname)) return "environment-host";
    }
    if (appleKey.test(key) || hostKey.test(key) || !value || /^(?:null|none|undefined|true|false)$/i.test(value)) continue;
    // Unquoted program expressions and schema annotations are not literal secrets.
    if (m[4] !== undefined && !/\.(?:ya?ml|json|env|ini|toml|properties|conf|cfg|txt|md|rst)$|(?:^|\/)\.env(?:\.|$)/i.test(path) &&
        !/^(?:[ \t]*export[ \t]+|[ \t]*)[A-Z][A-Z_0-9]*=/.test(line)) continue;
    if (/^(?:<[^>]+>|\$[A-Za-z_][A-Za-z0-9_]*|\$\{[A-Za-z_][A-Za-z0-9_]*(?::\?[^}]*)?\}|\$\{\{[^}]*\}\})$/.test(value)) continue;
    if (/^\$\{[A-Za-z_][A-Za-z0-9_]*:-\}$/.test(value) || fixturePasswords.get(path)?.has(value)) continue;
    return "literal-secret";
  }
}

export function checkText(text, path = "") {
  const findings = [];
  for (const [i, line] of text.split(/\r\n?|\n/).entries()) {
    const rules = new Set();
    for (const [rule, pattern] of markers) if (pattern.test(line)) rules.add(rule);
    for (const [value] of line.matchAll(guid)) {
      if (syntheticGuid.test(value) || (["infra/modules/services/platform.bicep", "infra/bicep/modules/platform.bicep"].includes(path) && value.toLowerCase() === acrPullId)) continue;
      rules.add("cloud-identifier");
    }
    for (const m of line.matchAll(email)) {
      if (exampleDomain(m[1]) || m[1].toLowerCase() === "users.noreply.github.com" || m[0].toLowerCase() === "noreply@github.com" || /^\d+\.\d+\.\d+\.patch$/i.test(m[1])) continue;
      rules.add("email-address");
    }
    for (const m of line.matchAll(credentialUrl)) if (riskyUrl(m, path)) rules.add("credential-url");
    for (const [host] of line.matchAll(azureHost)) {
      if (["infra/modules/network/network.bicep", "infra/bicep/modules/network.bicep"].includes(path) && host === ["private", "postgres", "database", "azure", "com"].join(".")) continue;
      rules.add("azure-resource-host");
    }
    for (const [, team] of line.matchAll(appleAppId)) {
      if (appleFixtures.get(path)?.includes(team)) continue;
      rules.add("apple-identifier");
    }
    for (const [address] of line.matchAll(privateAddress)) {
      const known = path === "scripts/public-data-rules.mjs"
        ? [...exampleNetworks.values()].some((networks) => networks.includes(address))
        : exampleNetworks.get(path)?.includes(address);
      if (!known) rules.add("private-network");
    }
    for (const [address] of line.matchAll(publicAddress)) {
      const [a, b, c, d] = address.split(".").map(Number);
      if (Math.max(a, b, c, d) > 255 || a === 0 || a === 10 || a === 127 || a >= 224 ||
          (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) continue;
      // RFC 5737 documentation networks are safe to use in sample configurations.
      if ((a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) ||
          (a === 203 && b === 0 && c === 113)) continue;
      rules.add("ip-address");
    }
    const field = fieldRule(line, path);
    if (field) rules.add(field);
    for (const rule of rules) findings.push({ rule, line: i + 1 });
  }
  return findings;
}
