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

function snapshotProject(t, profile) {
  const tmp = mkdtempSync(join(tmpdir(), "pipo-azd-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const param = "infra/main.bicepparam";
  const files = [param, "infra/main.bicep", ...globSync("infra/modules/**/*.bicep", { cwd: root }),
    ...globSync("infra/config/**/*.json", { cwd: root })];
  for (const file of files) {
    mkdirSync(dirname(join(tmp, file)), { recursive: true });
    copyFileSync(join(root, file), join(tmp, file));
  }
  const local = join(tmp, ".local", profile);
  mkdirSync(local, { recursive: true });
  const env = { ...process.env, AZURE_ENV_NAME: profile, POCKET_DB_ADMIN_PASSWORD: fixture,
    POCKET_DATABASE_URL: fixture, POCKET_MIGRATION_DATABASE_URL: fixture, POCKET_ENTRA_CLIENT_SECRET: fixture,
    POCKET_ENTRA_CLIENT_PEM: "", POCKET_APNS_KEY_PEM: "", POCKET_SCIM_TOKEN: fixture };
  return (config) => {
    writeFileSync(join(local, "params.local.json"), JSON.stringify(config));
    execFileSync(process.env.BICEP_CLI || "bicep", ["snapshot", param, "--mode", "overwrite",
      "--subscription-id", config.subscriptionId, "--tenant-id", config.subscriptionId, "--location", config.location],
    { cwd: tmp, env });
    const snapshot = readJson(join(tmp, "infra/main.snapshot.json"));
    assert.deepEqual(snapshot.diagnostics, [], config.phase);
    return snapshot.predictedResources;
  };
}

function gatewaySettings(groupId) {
  return {
    environmentId: groupId + "/providers/Microsoft.App/managedEnvironments/example-apps",
    environmentDomain: "apps.example.com", registryServer: "registry.example.com",
    registryIdentityId: groupId + "/providers/Microsoft.ManagedIdentity/userAssignedIdentities/example-pull",
    gatewayImageDigest: digest, publicHostname: "gateway.example.com",
  };
}

for (const profile of ["dev", "stg", "prod"]) {
  test(`azd phases apply the ${profile} capacity profile`, (t) => {
    const predict = snapshotProject(t, profile);
    const example = readJson(join(root, "params", profile + ".example.json"));
    assert.equal(example.schemaVersion, 2);
    assert.equal(example.configFile, `../infra/config/${profile}.json`);
    assert.equal(example.phase, "foundation");
    assert.equal(example.environmentName, profile);
    // The resource naming environment may differ from the sizing profile.
    const environmentName = profile === "stg" ? "qa" : example.environmentName;
    const prefix = `${environmentName}-${example.productName}`;
    const rg = `rg-${prefix}-svc`;
    const groupId = `/subscriptions/${example.subscriptionId}/resourceGroups/${rg}`;
    const profileOptions = readJson(join(root, "infra/config", profile + ".json"));
    const size = {};
    for (const area of ["container-apps", "postgresql", "container-registry"]) {
      const settings = readJson(join(root, "infra/config/capacity", area + ".json"));
      assert.ok(Object.hasOwn(settings.profiles, profileOptions.capacityProfile));
      Object.assign(size, settings.common, settings.profiles[profileOptions.capacityProfile]);
    }
    for (const [phase, expected] of Object.entries(phaseApps)) {
      const config = { ...example, environmentName, phase };
      if (phase !== "foundation") Object.assign(config, gatewaySettings(groupId));
      if (phase === "migration" || phase === "apps") {
        config.imageDigest = digest;
        config.customDomainCertificateId = config.environmentId + "/managedCertificates/example-gateway";
      }
      if (phase === "apps") Object.assign(config, {
        registrationImageDigest: digest, webImageDigest: digest,
        entraTenantId: example.subscriptionId, entraClientId: example.subscriptionId,
      });
      const resources = predict(config);
      const groups = resources.filter((r) => r.type === "Microsoft.Resources/resourceGroups");
      assert.deepEqual(groups.map((g) => g.name), phase === "foundation" ? [rg] : []);
      const apps = resources.filter((r) => r.type === "Microsoft.App/containerApps");
      const jobs = resources.filter((r) => r.type === "Microsoft.App/jobs");
      assert.deepEqual(apps.map((app) => app.name).sort(), expected.map((n) => prefix + "-" + n));
      for (const app of apps) {
        assert.ok(app.id.toLowerCase().startsWith(groupId.toLowerCase() + "/"), app.id);
        const role = app.name.slice(prefix.length + 1);
        if (role === "gateway") {
          const expectedDomains = phase === "gateway" ? [] : [{
            name: config.publicHostname,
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
        const vnet = resources.find((r) => r.type === "Microsoft.Network/virtualNetworks");
        assert.deepEqual(vnet.properties.addressSpace.addressPrefixes, config.network.addressSpaces);
        // A repeated foundation deployment must send the delegated subnets in the VNet PUT.
        const subnetValues = Object.fromEntries(vnet.properties.subnets.map((subnet) =>
          [subnet.name, [subnet.properties.addressPrefix, subnet.properties.delegations[0].properties.serviceName]]));
        assert.deepEqual(subnetValues, {
          containers: [config.network.subnetPrefixes.containers, "Microsoft.App/environments"],
          postgres: [config.network.subnetPrefixes.postgres, "Microsoft.DBforPostgreSQL/flexibleServers"],
        });
        const db = resources.find((r) => r.type === "Microsoft.DBforPostgreSQL/flexibleServers");
        assert.deepEqual(db.sku, { name: size.postgresSku, tier: size.postgresTier });
        assert.equal(db.properties.storage.storageSizeGB, size.postgresStorageSizeGB);
        assert.equal(resources.find((r) => r.type === "Microsoft.ContainerRegistry/registries").sku.name, size.registrySku);
      }
    }
  });
}

test("version 1 keeps the existing group and the original foundation and workload names", (t) => {
  const predict = snapshotProject(t, "dev");
  const example = readJson(join(root, "params/dev.example.json"));
  const config = { schemaVersion: 1, configFile: example.configFile, phase: "foundation",
    subscriptionId: example.subscriptionId, resourceGroupName: "rg-existing", location: example.location,
    prefix: "custom", addressSpace: example.network.addressSpaces[0],
    containerSubnetPrefix: example.network.subnetPrefixes.containers,
    databaseSubnetPrefix: example.network.subnetPrefixes.postgres };
  const groupId = `/subscriptions/${config.subscriptionId}/resourceGroups/rg-existing`;
  const resources = predict(config);
  assert.ok(resources.every((r) => r.type !== "Microsoft.Resources/resourceGroups"));
  const vnet = resources.find((r) => r.type === "Microsoft.Network/virtualNetworks");
  assert.equal(vnet.name, "pocket-dev-vnet");
  assert.ok(vnet.id.toLowerCase().startsWith(groupId.toLowerCase() + "/"));
  assert.deepEqual(vnet.properties.addressSpace.addressPrefixes, [config.addressSpace]);
  const gateway = predict({ ...config, phase: "gateway", ...gatewaySettings(groupId) });
  assert.equal(gateway.find((r) => r.type === "Microsoft.App/containerApps").name, "custom-gateway");
  assert.ok(gateway.every((r) => r.type !== "Microsoft.Resources/resourceGroups"));
});
