import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const api = join(root, "apps/api");
const windows = process.platform === "win32";
const python = join(api, ".venv", windows ? "Scripts/python.exe" : "bin/python");
const localBin = join(root, ".local/tools/postgres/bin");
const bin = process.env.PIPO_PG_BIN || (existsSync(localBin) ? localBin : "");
const pg = (tool) => join(bin, windows ? tool + ".exe" : tool);
const host = "127.0.0.1";

// Never inherit a developer's PostgreSQL connection or pytest selection.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(PG|PYTEST_|POCKET_|ENTRA_|DATABASE_URL$)/i.test(key)));
env.PYTHONUTF8 = "1";
env.PYTHONDONTWRITEBYTECODE = "1";
const options = { env, windowsHide: true, encoding: "utf8" };
if (!existsSync(python)) throw new Error("Run uv sync --locked in apps/api first.");
for (const tool of ["initdb", "pg_ctl"]) {
  if (!/PostgreSQL\) 17\./.test(execFileSync(pg(tool), ["--version"], options))) {
    throw new Error("Set PIPO_PG_BIN to the PostgreSQL 17 bin directory.");
  }
}

const listener = createServer().listen(0, host);
await once(listener, "listening");
const { port } = listener.address();
listener.close();
await once(listener, "close");

const dir = mkdtempSync(join(tmpdir(), "pi-po-pg-"));
const data = join(dir, "data");
const passwordFile = join(dir, "password");
const password = randomBytes(24).toString("hex");
const dsn = `postgresql://postgres:${password}@${host}:${port}`;
// Windows postgres inherits pg_ctl's handles. Private pipes would keep execFileSync waiting.
const ctl = (...args) => execFileSync(pg("pg_ctl"), ["-D", data, "-w", "-t", "30", ...args], {
  ...options, stdio: ["ignore", "inherit", "inherit"],
});

let child;
function cancel() {
  child?.kill();
  process.exitCode = 1;
}
process.on("SIGINT", cancel);
process.on("SIGTERM", cancel);
try {
  writeFileSync(passwordFile, password + "\n", { mode: 0o600 });
  execFileSync(pg("initdb"), [
    "-D", data, "-U", "postgres", "--auth=scram-sha-256", "--pwfile=" + passwordFile,
    "--encoding=UTF8", "--locale=C", "--no-sync",
  ], options);
  rmSync(passwordFile);
  ctl("-l", join(dir, "postgres.log"), "-o", `-h ${host} -p ${port} -c unix_socket_directories=`, "start");
  env.DATABASE_URL = env.POCKET_TEST_DATABASE_URL = dsn + "/postgres";
  env.POCKET_PILOT_TEST_DATABASE_URL = dsn + "/pocket_pilot_test";

  // Some standalone PostgreSQL distributions omit createdb. Use the API driver.
  execFileSync(python, ["-c", `
import asyncio, asyncpg, os
async def create_database():
    conn = await asyncpg.connect(os.environ["POCKET_TEST_DATABASE_URL"])
    try:
        await conn.execute("CREATE DATABASE pocket_pilot_test")
    finally:
        await conn.close()
asyncio.run(create_database())
`], options);
  child = spawn(python, ["-m", "pytest", "--basetemp", join(dir, "pytest"), "-p", "no:cacheprovider"], {
    ...options, cwd: api, stdio: "inherit",
  });
  const [code] = await once(child, "close");
  process.exitCode ||= code ?? 1;
} finally {
  if (existsSync(join(data, "postmaster.pid"))) ctl("-m", "immediate", "stop");
  rmSync(dir, { force: true, recursive: true, maxRetries: 5 });
}
