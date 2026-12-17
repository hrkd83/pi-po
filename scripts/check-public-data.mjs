import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { blockedPath, checkText } from "./public-data-rules.mjs";
import { issueCheckpoint, prepareCheckpoint, verifiedCheckpoint } from "./public-data-checkpoint.mjs";

// Only these already-published brand images have been reviewed as binary assets.
const reviewedAssets = {
  "apps/mobile/assets/adaptive-icon.png": "42647f2fd42328272e846489743f7c2cfafcaa5c8aacf7175cc130e9f42f4aee",
  "apps/mobile/assets/app-icon.png": "f234409cb2c795598e9b6c6ce473608deccd301230a0fd52063a1092feb7434a",
  "docs/brand/pi-po-icon.png": "f234409cb2c795598e9b6c6ce473608deccd301230a0fd52063a1092feb7434a",
  "docs/brand/pi-po-logo-inverse.png": "4764a4eb10ea86a5c4c2804624346201a88dceb745bb6eb510a3cf18ae8cebd6",
  "docs/brand/pi-po-logo.png": "378e61d35da50d270cb5f66e9d4bc2cff2c5f1b618062d00e9634a4ee7540031",
  "docs/brand/pi-po-mark.png": "be6b3288c7fb3f05ada8a67867cb32987bc035c22456c126a4d227c24080ccbb",
  "docs/brand/pi-po-preview.png": "57cfe6ba776bffc70da218ac1adfbb87f1fa9ed34040cef6b32dc51bc8c9dacc",
  "docs/brand/pi-po-wordmark.png": "11a0c51c33bb4472de7114b2865b0f0133ef28cdac0f95d3288f06c6f180b2fc"
};

const maxFileBytes = 4 * 1024 * 1024;
const oidPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const pendingBlobs = new Map();
const checkedCommits = new Set();
let privateTerms = [];
let failures = 0;
let fileCount = 0;

function runGit(args, input) {
  return spawnSync("git", ["--no-replace-objects", ...args], { input, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
}

function git(args, input) {
  const result = runGit(args, input);
  if (result.status !== 0) throw new Error("Git read failed");
  return result.stdout;
}

function report(rule, location, line) {
  // A filename, ref, Git identity or offending line may itself contain the secret.
  if (failures < 30) console.error("Public data check:", rule, "in", location, line ? "line " + line : "");
  failures++;
}

function inspectText(text, path, location) {
  for (const { rule, line } of checkText(text, path)) report(rule, location, line);
  if (privateTerms.length) {
    const lines = text.toLowerCase().split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
      if (privateTerms.some((term) => line.includes(term))) report("private-term", location, index + 1);
    }
  }
}

function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le", { fatal: true }).decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be", { fatal: true }).decode(bytes);
  return utf8.decode(bytes);
}

function collect(blob, mode, path) {
  const location = "file #" + (++fileCount);
  const pathRule = blockedPath(path);
  if (pathRule) {
    report(pathRule, location);
    return;
  }
  inspectText(path, "", location + " (name)");
  if (mode !== "100644" && mode !== "100755") {
    report("unreviewed-file-type", location);
    return;
  }
  if (!pendingBlobs.has(blob)) pendingBlobs.set(blob, new Map());
  const paths = pendingBlobs.get(blob);
  if (!paths.has(path)) paths.set(path, location);
}

function collectEntries(commit) {
  const output = commit
    ? git(["ls-tree", "-r", "-z", "--full-tree", commit])
    : git(["ls-files", "--stage", "-z"]);
  for (const entry of utf8.decode(output).split("\0")) {
    if (!entry) continue;
    const tab = entry.indexOf("\t");
    const [mode, second, third] = entry.slice(0, tab).split(" ");
    const blob = commit ? third : second;
    if (tab < 0 || !oidPattern.test(blob) || (!commit && third !== "0")) throw new Error("Invalid Git entry");
    collect(blob, mode, entry.slice(tab + 1));
  }
}

function inspectBlob(bytes, paths) {
  let content;
  try {
    content = decode(bytes);
  } catch {
    // Non-text content must match a reviewed asset at the exact path.
  }
  if (content === undefined || content.includes("\0")) {
    const hash = createHash("sha256").update(bytes).digest("hex");
    for (const [path, location] of paths) {
      if (reviewedAssets[path] !== hash) report("unreviewed-binary", location);
    }
  } else {
    for (const [path, location] of paths) inspectText(content, path, location);
  }
}

function inspectPendingBlobs() {
  const ids = [...pendingBlobs.keys()];
  if (!ids.length) return;
  const sizes = git(["cat-file", "--batch-check=%(objectsize)"], ids.join("\n") + "\n")
    .toString("ascii").trimEnd().split("\n");
  if (sizes.length !== ids.length) throw new Error("Incomplete Git object list");
  const readable = ids.filter((id, i) => {
    if (!/^\d+$/.test(sizes[i])) throw new Error("Missing Git object");
    if (Number(sizes[i]) <= maxFileBytes) return true;
    for (const location of pendingBlobs.get(id).values()) report("oversize-file", location);
    return false;
  });

  for (let start = 0; start < readable.length; start += 12) {
    const chunk = readable.slice(start, start + 12);
    const output = git(["cat-file", "--batch"], chunk.join("\n") + "\n");
    let cursor = 0;
    for (const id of chunk) {
      const end = output.indexOf(10, cursor);
      const [oid, type, size] = output.toString("ascii", cursor, end).split(" ");
      if (end < cursor || oid !== id || type !== "blob" || !/^\d+$/.test(size)) throw new Error("Invalid Git object");
      const next = end + 1 + Number(size);
      if (output[next] !== 10) throw new Error("Incomplete Git object");
      inspectBlob(output.subarray(end + 1, next), pendingBlobs.get(id));
      cursor = next + 1;
    }
  }
}

function checkCommit(commit) {
  if (checkedCommits.has(commit)) return;
  checkedCommits.add(commit);
  const location = "commit metadata #" + checkedCommits.size;
  const metadata = utf8.decode(git(["show", "-s", "--no-notes", "--no-show-signature",
    "--format=%an <%ae>%n%cn <%ce>%n%B", commit]));
  for (const identity of metadata.split("\n", 2)) inspectEmailForm(identity, location);
  inspectText(metadata, "", location);
  collectEntries(commit);
}

function target(revision) {
  let oid = git(["rev-parse", "--verify", "--end-of-options", revision + "^{object}"]).toString("ascii").trim();
  while (oidPattern.test(oid)) {
    const kind = git(["cat-file", "-t", oid]).toString("ascii").trim();
    if (kind === "commit") return oid;
    if (kind !== "tag") break;
    const tag = utf8.decode(git(["cat-file", "-p", oid]));
    inspectTag(tag);
    oid = tag.split("\n", 1)[0].replace(/^object /, "");
  }
  throw new Error("Expected a commit or tag pointing to a commit");
}

function scanHistory(tips, exclude) {
  if (git(["rev-parse", "--is-shallow-repository"]).toString().trim() !== "false") throw new Error("Incomplete history");
  const grafts = git(["rev-parse", "--git-path", "info/grafts"]).toString().trim();
  if (process.env.GIT_GRAFT_FILE || (existsSync(grafts) && readFileSync(grafts, "utf8").trim())) {
    throw new Error("History contains grafts");
  }
  const revisions = [...tips];
  if (exclude) revisions.push("^" + exclude);
  const list = git(["rev-list", "--stdin"], revisions.join("\n") + "\n").toString("ascii").trimEnd();
  for (const commit of list.split("\n")) {
    if (commit) checkCommit(commit);
  }
}

// The event base bounds a CI change. Only an official checkpoint can bound a local audit.
function checkRange(base, head) {
  if (/^0+$/.test(head)) return;
  const tip = target(head);
  let previous;
  if (!/^0+$/.test(base)) {
    // The remote's old tip may not be available locally after a force-push.
    const old = runGit(["rev-parse", "--verify", "--end-of-options", base + "^{commit}"]);
    if (old.status === 0) previous = old.stdout.toString("ascii").trim();
  }
  scanHistory([tip], previous);
  checkCommit(tip);
}

function repositoryTips() {
  const tips = new Set([target("HEAD")]);
  const listing = git(["for-each-ref", "--format=%(refname) %(objectname) %(objecttype)",
    "refs/heads/", "refs/remotes/", "refs/tags/"]);
  for (const row of utf8.decode(listing).trimEnd().split("\n")) {
    if (!row) continue;
    const [ref, oid, type] = row.split(" ");
    if (!oidPattern.test(oid)) throw new Error("Invalid ref");
    inspectText(ref, "", "ref name");
    tips.add(type === "commit" ? oid : target(oid));
  }
  return tips;
}

function inspectTag(raw) {
  const tagger = raw.split("\n\n", 1)[0].split("\n").find((line) => line.startsWith("tagger "));
  if (tagger) inspectEmailForm(tagger, "tag identity");
  inspectText(raw, "", "tag");
  return failures === 0;
}

function audit(tips, useCheckpoint, tip) {
  const baseline = useCheckpoint && !process.env.PIPO_PRIVATE_TERMS_FILE ? verifiedCheckpoint(tip) : null;
  scanHistory(tips, baseline);
  console.log(baseline ? "History since verified checkpoint " + baseline : "Checking full reachable history.");
}

function inspectEmailForm(identity, location) {
  // Git can infer an address containing the computer name or "(none)".
  if (!/<[^<>\s@]+@[^<>\s@]+\.[a-z]{2,}>/i.test(identity)) report("local-git-email", location);
}

function inspectIdentity() {
  for (const field of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
    const identity = utf8.decode(git(["var", field]));
    inspectEmailForm(identity, "Git identity");
    inspectText(identity, "", "Git identity");
  }
  const branch = runGit(["symbolic-ref", "--quiet", "HEAD"]);
  if (branch.status === 0) inspectText(utf8.decode(branch.stdout), "", "branch");
  else if (branch.status !== 1) throw new Error("Could not read branch");
}

function installHooks() {
  const configured = runGit(["config", "--get", "core.hooksPath"]);
  if (configured.status === 0 && configured.stdout.toString().trim() === ".githooks") return;
  const hooks = git(["rev-parse", "--git-path", "hooks"]).toString().trim();
  if (configured.status !== 1 || (existsSync(hooks) && readdirSync(hooks).some((name) => !name.endsWith(".sample")))) {
    console.error("Existing Git hooks detected. Integrate .githooks with the current hooks before enabling.");
    process.exitCode = 1;
    return;
  }
  for (const name of ["pre-commit", "commit-msg", "pre-push"]) {
    if (!existsSync(".githooks/" + name)) throw new Error("Missing hook");
  }
  git(["config", "--local", "core.hooksPath", ".githooks"]);
  console.log("Enabled .githooks for this checkout.");
}

function main([command, ...args]) {
  if (command === "install" && !args.length) return installHooks();
  const dictionary = process.env.PIPO_PRIVATE_TERMS_FILE;
  if (dictionary) privateTerms = utf8.decode(readFileSync(dictionary)).toLowerCase()
    .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

  let checkpoint;
  if (command === "staged" && !args.length) {
    collectEntries();
  } else if (command === "message" && args.length === 1) {
    inspectText(decode(readFileSync(args[0])), "", "commit message");
    inspectIdentity();
  } else if (command === "tree" && args.length <= 1) {
    checkCommit(target(args[0] || "HEAD"));
  } else if (command === "range" && args.length === 2) {
    checkRange(...args);
  } else if (command === "all-history" && !args.length) {
    audit(repositoryTips(), false);
  } else if (command === "issue-checkpoint" && !args.length) {
    checkpoint = prepareCheckpoint();
    audit([checkpoint.commit], true, checkpoint.commit);
    checkCommit(checkpoint.commit);
  } else if (command === "push" && !args.length) {
    const tips = repositoryTips();
    for (const update of utf8.decode(readFileSync(0)).trim().split("\n")) {
      if (!update) continue;
      const [localRef, head, remoteRef, base, ...rest] = update.trim().split(/\s+/);
      if (rest.length || !oidPattern.test(head) || !oidPattern.test(base)) throw new Error("Malformed pre-push input");
      inspectText(localRef + "\n" + remoteRef, "", "push ref");
      if (!/^0+$/.test(head)) {
        const tip = target(head);
        tips.add(tip);
        checkCommit(tip);
      }
    }
    audit(tips, true);
  } else {
    throw new Error("Invalid arguments");
  }
  inspectPendingBlobs();
  if (!failures && checkpoint) {
    const name = issueCheckpoint(checkpoint, inspectTag);
    console.log(name);
  }
  if (failures) {
    console.error("Public data check blocked (" + failures + " findings). Values and paths are hidden.");
    process.exitCode = 1;
  } else {
    console.log("Public data check passed.");
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (error.code === "CHECKPOINT_TAG_CONFLICT") {
    console.error("Fetch the official checkpoint tags and verify the local tag before retrying (see docs/public-data-check.md).");
  } else {
    console.error("Public data check could not complete. Check the command, Git objects/history and optional dictionary.");
  }
  process.exitCode = 2;
}
