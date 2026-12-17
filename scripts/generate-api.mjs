import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const api = join(root, "apps/api");
const client = join(root, "packages/api-client");
const destination = join(client, "src/schema.d.ts");
const temp = mkdtempSync(join(tmpdir(), "pocket-openapi-"));

try {
  const source = join(temp, "openapi.json");
  const generated = join(temp, "schema.d.ts");
  writeFileSync(source, execFileSync("uv", ["run", "--locked", "python", "-m", "pocket.openapi"], {
    cwd: api,
    maxBuffer: 8 * 1024 * 1024,
  }));
  execFileSync("pnpm", ["exec", "openapi-typescript", source, "-o", generated], {
    cwd: client,
    stdio: "inherit",
  });
  const next = readFileSync(generated, "utf8");
  if (process.argv.includes("--check")) {
    if (readFileSync(destination, "utf8") !== next) {
      console.error("OpenAPI types are out of date. Run pnpm api:generate.");
      process.exitCode = 1;
    }
  } else {
    writeFileSync(destination, next);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
