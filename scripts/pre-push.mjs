import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

// The data check needs every ref update, including new branches and deletions.
const input = readFileSync(0);
const scan = spawnSync(process.execPath, ["scripts/check-public-data.mjs", "push"], {
  input, stdio: ["pipe", "inherit", "inherit"],
});
if (scan.error) throw scan.error;
if (scan.status !== 0) process.exit(scan.status ?? 1);

const revisions = new Set(input.toString("utf8").trim().split("\n")
  .map((line) => line.split(/\s+/)[1]).filter((id) => id && !/^0+$/.test(id)));
if (!revisions.size) process.exit(0);

function checkTestedTree() {
  for (const revision of revisions) {
    const diff = spawnSync("git", ["diff", "--quiet", revision, "--"], { stdio: "inherit" });
    if (diff.status !== 0) {
      console.error("Local tests must run on the code being pushed. Check out the pushed revision and commit or stash tracked changes.");
      process.exit(1);
    }
  }
}

checkTestedTree();
await import("./verify.mjs");
checkTestedTree();
