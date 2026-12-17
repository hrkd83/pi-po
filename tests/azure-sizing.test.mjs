import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const digest = "sha256:" + "a".repeat(64);
const fixture = "compile-only";
const phaseApps = {
  foundation: [],
  gateway: ["gateway"],
  migration: ["gateway"],
  apps: ["api", "gateway", "registration", "web", "worker"],
};

for (const profile of ["dev", "stg", "prod"]) {
  test(`azd phases apply the ${profile} capacity profile`, (t) => {
    const tmp = mkdtempSync(join(tmpdir(), "pipo-azd-"));
    t.after(() => rmSync(tmp, { recursive: true, force: true }));
    // Keep local inputs and the generated snapshot away from the real checkout.
    const param = "infra/main.bicepparam";
    const files = [param, "infra/main.bicep",
      ...globSync("infra/modules/**/*.bicep", { cwd: root }), ...globSync("infra/config/**/*.json", { cwd: root })];
    for (const file of files) {
      mkdirSync(dirname(join(tmp, file)), { recursive: true });
      copyFileSync(join(root, file), join(tmp, file));
    }
    const local = join(tmp, ".local", profile);
    mkdirSync(local, { recursive: true });
    const example = readJson(join(root, "params", profile + ".example.json"));
    assert.equal(example.schemaVersion, 1);
    assert.equal(example.configFile, `../infra/config/${profile}.json`);
    assert.equal(example.phase, "gateway");
    const env = { ...process.env, AZURE_ENV_NAME: profile, POCKET_DB_ADMIN_PASSWORD: fixture,
      POCKET_DATABASE_URL: fixture, POCKET_MIGRATION_DATABASE_URL: fixture, POCKET_ENTRA_CLIENT_SECRET: fixture,
      POCKET_ENTRA_CLIENT_PEM: "", POCKET_APNS_KEY_PEM: "", POCKET_SCIM_TOKEN: fixture };
    const profileOptions = readJson(join(root, "infra/config", profile + ".json"));
    const size = {};
    for (const area of ["container-apps", "postgresql", "container-registry"]) {
      const settings = readJson(join(root, "infra/config/capacity", area + ".json"));
      assert.ok(Object.hasOwn(settings.profiles, profileOptions.capacityProfile));
      Object.assign(size, settings.common, settings.profiles[profileOptions.capacityProfile]);
    }
    for (const [phase, expected] of Object.entries(phaseApps)) {
      const config = { ...example, phase };
      if (phase === "foundation") Object.assign(config, {
        addressSpace: "192.0.2.0/24", containerSubnetPrefix: "192.0.2.0/26", databaseSubnetPrefix: "192.0.2.64/28",
      });
      if (phase === "migration" || phase === "apps") {
        config.imageDigest = digest;
        config.customDomainCertificateId = example.environmentId + "/managedCertificates/example-gateway";
      }
      if (phase === "apps") Object.assign(config, {
        registrationImageDigest: digest, webImageDigest: digest,
        entraTenantId: example.subscriptionId, entraClientId: example.subscriptionId,
      });
      writeFileSync(join(local, "params.local.json"), JSON.stringify(config));
      execFileSync(process.env.BICEP_CLI || "bicep", [
        "snapshot", param, "--mode", "overwrite", "--subscription-id", example.subscriptionId,
        "--tenant-id", example.subscriptionId, "--location", config.location,
      ], { cwd: tmp, env });
      const snapshot = readJson(join(tmp, "infra/main.snapshot.json"));
      assert.equal(snapshot.diagnostics.length, 0, phase);
      const resources = snapshot.predictedResources;
      const apps = resources.filter((r) => r.type === "Microsoft.App/containerApps");
      const jobs = resources.filter((r) => r.type === "Microsoft.App/jobs");
      assert.deepEqual(apps.map((app) => app.name).sort(), expected.map((n) => config.prefix + "-" + n));
      for (const app of apps) {
        const role = app.name.slice(config.prefix.length + 1);
        if (role === "gateway") {
          const expectedDomains = phase === "gateway" ? [] : [{
            name: example.publicHostname,
            certificateId: config.customDomainCertificateId,
            bindingType: "SniEnabled",
          }];
          assert.deepEqual(app.properties.configuration.ingress.customDomains, expectedDomains);
        }
        const { containers, scale } = app.properties.template;
        const workload = role === "api" || role === "worker" ? role : "frontend";
        assert.deepEqual(containers[0].resources, size[workload + "Resources"]);
        assert.deepEqual(scale, role === "worker" ? size.workerScale : size.httpScale);
        assert.ok(scale.minReplicas >= 1 && scale.maxReplicas >= scale.minReplicas, app.name);
        if (profile === "dev") assert.equal(scale.minReplicas, 1, app.name);
      }
      assert.equal(jobs.length, phase === "migration" || phase === "apps" ? 1 : 0);
      if (jobs.length) {
        assert.equal(jobs[0].properties.configuration.triggerType, "Manual");
        assert.deepEqual(jobs[0].properties.template.containers[0].resources, size.migrationResources);
      }
      if (phase === "foundation") {
        const db = resources.find((r) => r.type === "Microsoft.DBforPostgreSQL/flexibleServers");
        assert.deepEqual(db.sku, { name: size.postgresSku, tier: size.postgresTier });
        assert.equal(db.properties.storage.storageSizeGB, size.postgresStorageSizeGB);
        assert.equal(resources.find((r) => r.type === "Microsoft.ContainerRegistry/registries").sku.name, size.registrySku);
      }
    }
  });
}
