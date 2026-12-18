import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const api = join(root, "apps/api");
const windows = process.platform === "win32";
const env = { ...process.env, CI: "true", EXPO_NO_TELEMETRY: "1" };
env.PATH = [join(root, ".local/tools"), process.env.PATH].join(delimiter);
const bicep = windows ? "bicep.exe" : "bicep";
env.BICEP_CLI ||= [".azd", ".azure"].map((dir) => join(homedir(), dir, "bin", bicep))
  .find(existsSync) ?? bicep;

async function run(command, args, cwd = root) {
  console.log(">", command, ...args);
  // On Windows pnpm may be a .cmd shim. Its arguments below are fixed literals.
  const options = { cwd, env, stdio: "inherit" };
  const child = windows && command === "pnpm"
    ? spawn("cmd.exe", ["/d", "/c", command, ...args], options)
    : spawn(command, args, options);
  const [code] = await once(child, "close");
  if (code !== 0) throw new Error(`Failed: ${command} ${args.join(" ")}`);
}

async function checkApi() {
  await run("uv", ["run", "--locked", "ruff", "check"], api);
  await run("uv", ["run", "--locked", "pyright"], api);
  await run(process.execPath, ["scripts/test-api-local.mjs"]);
}

async function checkFrontend() {
  await run("pnpm", ["install", "--frozen-lockfile"]);
  await run("pnpm", ["api:check"]);
  await run("pnpm", ["lint"]);
  await run("pnpm", ["typecheck"]);
  await run("pnpm", ["--filter", "@pocket/mobile", "test"]);
}

async function checkInfra() {
  for (const suite of ["deployment-network", "deployment-providers"]) {
    await run("pwsh", ["-NoProfile", "-File", `tests/${suite}.test.ps1`]);
  }
  await run(process.execPath, ["--test", "tests/azure-sizing.test.mjs"]);
}

// The OpenAPI comparison and API tests share this virtual environment.
await run("uv", ["sync", "--locked"], api);
const results = await Promise.allSettled([
  checkApi(), checkFrontend(), checkInfra(),
  run(process.execPath, ["--test", "tests/public-data.test.mjs"]),
]);
for (const result of results) {
  if (result.status === "rejected") {
    console.error(result.reason.message);
    process.exitCode = 1;
  }
}
if (!process.exitCode) console.log("Local verification passed.");
