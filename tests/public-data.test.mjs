import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../", import.meta.url));

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "pipo-public-data-"));
  t.after(() => rmSync(directory, { recursive: true, force: true, maxRetries: 3 }));
  const work = join(directory, "work");
  mkdirSync(work);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("GIT_")),
  );
  delete env.PIPO_PRIVATE_TERMS_FILE;
  Object.assign(env, {
    GIT_CONFIG_GLOBAL: join(directory, "gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "file",
    GIT_TERMINAL_PROMPT: "0",
  });

  function run(program, args) {
    const result = spawnSync(program, args, { cwd: work, env, encoding: "utf8" });
    if (result.error) throw result.error;
    assert.equal(result.signal, null);
    return { status: result.status, output: result.stdout + result.stderr };
  }
  const git = (...args) => run("git", args);
  const scan = (...args) => run(process.execPath, ["scripts/check-public-data.mjs", ...args]);
  const write = (name, content) => writeFileSync(join(work, name), content);

  passed(git("init", "--quiet", "--initial-branch=main"));
  passed(git("config", "user.name", "Guard Test"));
  passed(git("config", "user.email", "guard@example.com"));
  passed(git("config", "core.autocrlf", "false"));
  for (const name of [
    ".githooks/pre-commit",
    ".githooks/commit-msg",
    ".githooks/pre-push",
    "scripts/check-public-data.mjs",
    "scripts/public-data-rules.mjs",
  ]) {
    const destination = join(work, name);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(source, name), destination);
    if (name.startsWith(".githooks/")) chmodSync(destination, 0o755);
  }
  passed(git("config", "core.hooksPath", ".githooks"));
  write(".gitignore", "/.local/\n");
  passed(git("add", "--", ".gitignore"));
  passed(git("commit", "--quiet", "-m", "Add local exclusions"));
  return { directory, work, git, scan, write, env };
}

function passed(result) {
  assert.equal(result.status, 0, "Expected the local Git operation to pass");
}

function blocked(result, sensitiveValue) {
  assert.notEqual(result.status, 0, "Expected the public data check to reject this input");
  assert.ok(result.output.includes("Public data check blocked"), "Expected a policy finding");
  if (sensitiveValue) {
    assert.ok(!result.output.includes(sensitiveValue), "The check printed the sensitive value");
  }
}

function syntheticToken() {
  return ["gh", "p_", randomBytes(18).toString("hex")].join("");
}

test("pre-commit checks the staged contents, including public example files", (t) => {
  const { git, write } = fixture(t);
  const name = ".env.example";
  const token = syntheticToken();
  write(name, "SCIM_TOKEN=\n");
  passed(git("add", "--", name));
  write(name, `SCIM_TOKEN=${token}\n`);
  passed(git("commit", "--quiet", "-m", "Add a blank example"));

  passed(git("add", "--", name));
  write(name, "SCIM_TOKEN=\n");
  blocked(git("commit", "--quiet", "-m", "Update the example"), token);
});

test("pre-commit rejects forced private paths and secrets in UTF-16 text", (t) => {
  const { work, git, write } = fixture(t);
  mkdirSync(join(work, ".local"));
  write(".local/notes.md", "");
  passed(git("add", "-f", "--", ".local/notes.md"));
  blocked(git("commit", "--quiet", "-m", "Add an empty private file"));
  passed(git("rm", "--cached", "--", ".local/notes.md"));

  const name = "配備 メモ.txt";
  const token = syntheticToken();
  write(name, Buffer.from(`\uFEFF${token}\r\n`, "utf16le"));
  passed(git("add", "--", name));
  blocked(git("commit", "--quiet", "-m", "Add UTF-16 notes"), token);
});

test("commit-msg checks the body without printing the matching value", (t) => {
  const { git } = fixture(t);
  const token = syntheticToken();
  blocked(git("commit", "--allow-empty", "-m", "Public subject", "-m", token), token);
});

test("checks cloud IDs, deployment hosts and private keys while accepting public examples", (t) => {
  const { git, scan, write } = fixture(t);
  const filename = "deployment.md";
  write(filename, ["<tenant-id>", "https://gateway.example.com", "-----BEGIN PUBLIC KEY-----"].join("\n"));
  passed(git("add", "--", filename));
  passed(scan("staged"));

  const samples = [
    ["cloud-identifier", randomUUID()],
    ["azure-resource-host", ["gateway", "area", "azurecontainerapps", "io"].join(".")],
    ["private-key", ["-----BEGIN", "PRIVATE KEY-----"].join(" ")],
  ];
  write(filename, samples.map(([, value]) => value).join("\n"));
  passed(git("add", "--", filename));
  const result = scan("staged");
  for (const [rule, value] of samples) {
    blocked(result, value);
    assert.ok(result.output.includes(rule), "Expected rule " + rule);
  }
});

test("optional private terms are checked without disclosing the dictionary entry", (t) => {
  const { directory, env, git, scan, write } = fixture(t);
  const term = "project-" + randomBytes(8).toString("hex");
  write("notes.md", term.toUpperCase());
  passed(git("add", "--", "notes.md"));
  passed(scan("staged"));
  env.PIPO_PRIVATE_TERMS_FILE = join(directory, "terms.txt");
  writeFileSync(env.PIPO_PRIVATE_TERMS_FILE, term + "\n");
  const result = scan("staged");
  blocked(result, term.toUpperCase());
  assert.ok(!result.output.includes(term));
  assert.ok(result.output.includes("private-term"));
});

test("pre-push checks an intermediate commit even when the new tip is clean", (t) => {
  const { directory, git, scan, write } = fixture(t);
  const remote = join(directory, "remote.git");
  passed(git("init", "--quiet", "--bare", remote));
  passed(git("remote", "add", "local", remote));
  passed(git("push", "--quiet", "local", "main"));
  const firstCommit = git("rev-parse", "HEAD").output.trim();

  const token = syntheticToken();
  write("notes.md", token);
  passed(git("add", "--", "notes.md"));
  // Seed an older, unchecked commit in the temporary repository.
  passed(git("-c", "core.hooksPath=empty-hooks", "commit", "--quiet", "-m", "Add notes"));
  blocked(scan("tree", "HEAD"), token);
  passed(git("rm", "--", "notes.md"));
  passed(git("commit", "--quiet", "-m", "Remove notes"));
  passed(scan("tree", "HEAD"));

  blocked(git("push", "--quiet", "local", "main"), token);
  const remoteHead = git("--git-dir", remote, "rev-parse", "refs/heads/main");
  passed(remoteHead);
  assert.equal(remoteHead.output.trim(), firstCommit);
});
