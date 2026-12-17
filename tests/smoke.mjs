import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const base = new URL(process.env.POCKET_TEST_ORIGIN || "http://localhost:3000");
const testId = randomUUID().slice(0, 8);

async function request(path, { method = "GET", token, body, headers = {}, status } = {}) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(token ? { authorization: "Bearer " + token } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  if (status) assert.equal(response.status, status, method + " " + path + " " + raw);
  else assert.ok(response.ok, method + " " + path + " " + response.status + " " + raw);
  return raw ? JSON.parse(raw) : null;
}

async function login(userId) {
  const { token, user } = await request("/api/demo/login", {
    method: "POST", body: { userId, client: "app" },
  });
  assert.equal(user.id, userId);
  assert.ok(token);
  return token;
}

const health = await request("/health");
assert.equal(health.ok, true);
assert.equal((await request("/health/live")).ok, true);
assert.equal((await request("/health/ready")).ok, true);
for (const path of ["/", "/groups", "/enroll", "/setup/", "/admin/", "/admin/alerts/preview"]) {
  const page = await fetch(new URL(path, base), { headers: { accept: "text/html" } });
  assert.equal(page.status, 200, path);
  assert.match(page.headers.get("content-type") || "", /^text\/html\b/, path);
  await page.body?.cancel();
}
for (const path of ["/setup", "/admin/register", "/admin/register/", "/admin/?enroll=1"]) {
  const page = await fetch(new URL(path, base), { redirect: "manual" });
  assert.ok([301, 302, 307, 308].includes(page.status), path);
  assert.equal(new URL(page.headers.get("location"), base).pathname, "/setup/", path);
  await page.body?.cancel();
}
for (const [path, ownAssets, otherAssets] of [
  ["/setup/", "/pocket-setup-assets/", "/pocket-web-assets/"],
  ["/admin/", "/pocket-web-assets/", "/pocket-setup-assets/"],
  ["/admin/alerts/preview", "/pocket-web-assets/", "/pocket-setup-assets/"],
]) {
  const response = await fetch(new URL(path, base));
  assert.match(response.headers.get("cache-control") || "", /no-cache/, path);
  const page = await response.text();
  const sources = Array.from(page.matchAll(/(?:src|href)="([^"?]+)"/g), (match) => match[1]);
  const entry = sources.find((source) => source.startsWith(ownAssets) && source.endsWith(".js"));
  assert.ok(entry, path + " should load its own application bundle");
  assert.ok(!sources.some((source) => source.startsWith(otherAssets)), path + " must not load the other web app");
  const asset = await fetch(new URL(entry, base));
  assert.ok(asset.ok, entry + " should load");
  assert.match(asset.headers.get("content-type") || "", /javascript/, entry);
  assert.match(asset.headers.get("cache-control") || "", /immutable/, entry);
  await asset.body?.cancel();
}
for (const prefix of ["/pocket-setup-assets/", "/pocket-web-assets/"]) {
  const path = prefix + "missing-" + testId + ".js";
  const asset = await fetch(new URL(path, base));
  assert.equal(asset.status, 404, path + " must not fall back to a SPA shell");
  await asset.body?.cancel();
}

const registration = await fetch(new URL("/api/demo/enrollment", base), {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ userId: "admin" }),
});
assert.ok(registration.ok, "demo registration should issue a PC ticket");
assert.equal((await registration.json()).ok, true);
const registrationCookies = registration.headers.getSetCookie();
assert.equal(registrationCookies.length, 1);
assert.match(registrationCookies[0], /^pocket_pc=/);
assert.match(registrationCookies[0], /HttpOnly/i);
const registrationHeaders = { cookie: registrationCookies[0].split(";", 1)[0] };
const registrationSession = await request("/api/session", { headers: registrationHeaders });
assert.equal(registrationSession.enrollmentUser.id, "admin");
assert.equal(registrationSession.user, null);
await request("/api/admin/users", { headers: registrationHeaders, status: 401 });
const enrollment = await request("/api/enrollment/start", { method: "POST", headers: registrationHeaders });
assert.match(enrollment.qrDataUrl, /^data:image\/png;base64,/);
await request("/api/does-not-exist", { status: 404 });
await request("/api/groups", { status: 401 });
const admin = await login("admin");
const aoi = await login("aoi");
const ren = await login("ren");
await request("/api/admin/users", { token: aoi, status: 403 });

const incident = {
  kind: "incident", status: "investigating", title: "社内VPNの接続障害 " + testId,
  body: "社外から社内VPNに接続できない状況を調査しています。",
  impact: "社内VPNが必要なシステムに接続できません。",
  workaround: "クラウドで利用できる業務はそのまま続けてください。",
  nextUpdateAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
};
await request("/api/alerts", { method: "POST", token: aoi, body: incident, status: 403 });
const { alert } = await request("/api/alerts", { method: "POST", token: admin, body: incident });
assert.ok(alert.id);
const alertPath = "/api/alerts/" + alert.id;

async function employeeNotice(token, id = alert.id) {
  const { alerts } = await request("/api/alerts", { token });
  const notice = alerts.find((item) => item.id === id);
  assert.ok(notice, "all active employees should receive the notice");
  return notice;
}

const initial = await employeeNotice(aoi);
assert.equal(initial.kind, "incident");
assert.equal(initial.status, "investigating");
assert.equal(initial.impact, incident.impact);
assert.equal(initial.workaround, incident.workaround);
assert.equal(initial.readAt, null);
assert.equal((await employeeNotice(ren)).id, initial.id);
assert.equal((await employeeNotice(admin)).id, initial.id);

const read = await request(alertPath + "/read", { method: "POST", token: aoi, body: { updatedAt: initial.updatedAt } });
assert.ok(read.readAt);
const initialResults = await request(alertPath + "/status", { token: admin });
assert.ok(initialResults.recipients.find((entry) => entry.userId === "aoi").readAt);
assert.equal(initialResults.recipients.find((entry) => entry.userId === "ren").readAt, null);
const initialReminder = await request(alertPath + "/remind", { method: "POST", token: admin });
assert.equal(initialReminder.targetCount, initialResults.recipients.filter((entry) => !entry.readAt).length);

const firstUpdate = { body: "認証連携で接続が止まることを確認しました。", status: "identified" };
const secondUpdate = { body: "社内VPNを復旧しました。再接続してください。", status: "resolved" };
await request(alertPath + "/updates", { method: "POST", token: aoi, body: firstUpdate, status: 403 });
await request(alertPath + "/updates", { method: "POST", token: admin, body: firstUpdate });
await request(alertPath + "/updates", { method: "POST", token: admin, body: secondUpdate });
const resolved = await employeeNotice(aoi);
assert.equal(resolved.status, "resolved");
assert.equal(resolved.nextUpdateAt, null);
assert.equal(resolved.readAt, null, "new timeline entries should mark the notice unread again");
assert.deepEqual(resolved.updates.map((update) => update.body), [firstUpdate.body, secondUpdate.body]);
const staleRead = await request(alertPath + "/read", { method: "POST", token: aoi, body: { updatedAt: initial.updatedAt } });
assert.equal(staleRead.readAt, null, "an outdated client must not mark a newer update as read");
assert.ok((await request(alertPath + "/read", { method: "POST", token: aoi, body: { updatedAt: resolved.updatedAt } })).readAt);
const results = await request(alertPath + "/status", { token: admin });
const reminder = await request(alertPath + "/remind", { method: "POST", token: admin });
assert.equal(reminder.targetCount, results.recipients.filter((entry) => !entry.readAt).length);
assert.equal(reminder.notificationStatus, "not_configured");

const { alert: feature } = await request("/api/alerts", {
  method: "POST", token: admin, body: {
    kind: "feature", title: "会議室の空き状況を検索 " + testId,
    body: "社内ポータルの会議室予約を開き、現在空いている会議室を検索できます。",
  },
});
assert.equal((await employeeNotice(ren, feature.id)).kind, "feature");
assert.equal((await employeeNotice(ren, feature.id)).status, null);

const { alert: legacy } = await request("/api/alerts", {
  method: "POST", token: admin,
  body: { title: "旧形式の互換確認 " + testId, body: "旧クライアントでのみ回答します。", choices: ["確認済み", "確認中"], recipientIds: ["aoi"] },
});
const legacyPath = "/api/alerts/" + legacy.id;
await request(legacyPath + "/answer", { method: "POST", token: ren, body: { choice: "確認済み" }, status: 404 });
await request(legacyPath + "/answer", { method: "POST", token: aoi, body: { choice: "確認済み" } });
assert.equal((await employeeNotice(aoi, legacy.id)).answer, "確認済み");

const { group } = await request("/api/groups", {
  method: "POST", token: aoi, body: { name: "チャット確認 " + testId, memberIds: ["ren"] },
});
const groupPath = "/api/groups/" + group.id;
const denied = await fetch(new URL(groupPath + "/messages", base), { headers: { authorization: "Bearer " + admin } });
assert.ok([403, 404].includes(denied.status));
const post = { body: "社外から連絡できるかの確認です。", clientMessageId: randomUUID() };
const [sent, repeat] = await Promise.all([
  request(groupPath + "/messages", { method: "POST", token: aoi, body: post }),
  request(groupPath + "/messages", { method: "POST", token: aoi, body: post }),
]);
assert.equal(sent.message.id, repeat.message.id);
const received = await request(groupPath + "/messages", { token: ren });
assert.equal(received.messages.filter((message) => message.id === sent.message.id).length, 1);
await request(groupPath + "/read", { method: "POST", token: ren, body: { messageId: sent.message.id } });
await request(groupPath + "/messages", {
  method: "POST", token: ren, body: { body: "受信しました。", clientMessageId: randomUUID() },
});
await request(groupPath + "/members", { method: "PUT", token: aoi, body: { memberIds: ["aoi"] } });
await request(groupPath + "/messages", { token: ren, status: 403 });
await request(groupPath + "/members", { method: "PUT", token: aoi, body: { memberIds: ["aoi", "ren"] } });
assert.deepEqual((await request(groupPath + "/messages", { token: ren })).messages, []);
await request(groupPath + "/leave", { method: "POST", token: aoi, body: {} });
assert.equal((await request(groupPath, { token: ren })).canManage, true);

try {
  await request("/api/admin/users/ren", { method: "PATCH", token: admin, body: { suspended: true } });
  await request("/api/alerts", { token: ren, status: 401 });
} finally {
  await request("/api/admin/users/ren", { method: "PATCH", token: admin, body: { suspended: false } });
}
await request("/api/alerts", { token: ren, status: 401 });
await login("ren");

if (process.env.POCKET_TEST_SCIM_TOKEN) {
  const headers = {
    authorization: "Bearer " + process.env.POCKET_TEST_SCIM_TOKEN,
    "content-type": "application/scim+json",
  };
  const userName = "scim-" + testId + "@example.test";
  const externalId = randomUUID();
  const provisionedUser = {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
    userName, externalId, displayName: "SCIM検証社員", active: true,
  };
  await request("/scim/v2/Users", { status: 401 });
  const created = await request("/scim/v2/Users", {
    method: "POST", headers, body: provisionedUser, status: 201,
  });
  const paths = "/scim/v2/Users/" + created.id;
  const matches = await request("/scim/v2/Users?filter=" + encodeURIComponent('userName eq "' + userName + '"'), { headers });
  assert.equal(matches.totalResults, 1);
  await request(paths, { method: "PATCH", headers, body: {
    schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
    Operations: [{ op: "Replace", path: "active", value: "false" }],
  }});
  const updated = await request(paths, { headers });
  assert.equal(updated.active, false);
  await request("/api/admin/users/" + created.id, { method: "PATCH", token: admin, body: { suspended: true } });
  await request(paths, { method: "DELETE", headers });
  await request(paths, { headers, status: 404 });
  const restored = await request("/scim/v2/Users", {
    method: "POST", headers, body: provisionedUser, status: 201,
  });
  assert.equal(restored.id, created.id);
  const { users } = await request("/api/admin/users", { token: admin });
  assert.equal(users.find((user) => user.id === restored.id).suspended, true);
}

console.log("pi-po smoke test passed: independent web bundles, scoped enrollment, authorization, IT incident publishing and resolution, read tracking, reminders, feature announcements, group chat, session revocation" +
  (process.env.POCKET_TEST_SCIM_TOKEN ? ", SCIM" : "") + ".");
