// Read-only release admission. No GitHub API, signing key or publication credential is used.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

type Job = { result: string; outputs: Record<string, string> };
type Needs = Record<string, Job>;
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const requireThat: (condition: unknown, message: string) => asserts condition = (condition, message) => {
  if (!condition) throw new Error(message);
};

const prerequisites = (needs: Needs): string => {
  const sha = needs.source?.outputs.sha;
  requireThat(sha && /^[a-f0-9]{40}$/.test(sha), "Missing final source.");
  for (const name of ["source", "changes", "secret-scan", "checks", "android"]) {
    requireThat(needs[name]?.result === "success", `${name} did not succeed.`);
    requireThat(needs[name]?.outputs.sha === sha, `${name} source mismatch.`);
  }
  // Release change detection always selects native tests; PR-only skips never admit a release.
  requireThat(needs.changes?.outputs.nativeTests === "true", "Missing release native-test decision.");
  requireThat(needs["native-tests"]?.result === "success", "Native tests did not succeed.");
  requireThat(needs["native-tests"]?.outputs.sha === sha, "Native tests source mismatch.");
  if (needs.checks?.outputs.release_tag) {
    requireThat(needs.notes?.result === "success" && needs.notes.outputs.outcome === "success", "Missing patch notes.");
    requireThat(needs.notes.outputs.sha === sha, "Patch notes source mismatch.");
  }
  return sha;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, path] = process.argv.slice(2);
  requireThat(path, "Expected an evidence file.");
  requireThat(command === "prerequisites", "Unknown release-gate command.");
  console.log(`sha=${prerequisites(json(path))}`);
}
