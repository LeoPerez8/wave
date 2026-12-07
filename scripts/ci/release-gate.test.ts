import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./release-gate.ts", import.meta.url));
const sha = "b".repeat(40); // The version/autofix commit, after the event's aaaaaaa.
const evidence = () => Object.fromEntries(
  ["source", "changes", "secret-scan", "checks", "native-tests", "android", "notes"].map((job) => [job, {
    result: "success", outputs: { sha, nativeTests: "true", release_tag: "v1.2.3-ti", outcome: "success" },
  }]),
);
const run = (args: string[], env = {}) => spawnSync(process.execPath, [script, ...args], {
  encoding: "utf8", env: { ...process.env, ...env },
});

it("accepts only successful prerequisites for the selected final source before signing", () => {
  const dir = mkdtempSync(join(tmpdir(), "wave-gate-"));
  const path = join(dir, "needs.json");
  const needs = evidence();
  writeFileSync(path, JSON.stringify(needs));
  const success = run(["prerequisites", path]);
  assert.equal(success.status, 0, success.stderr);
  assert.match(success.stdout, new RegExp(`sha=${sha}`));
  for (const job of ["secret-scan", "checks", "native-tests", "android", "changes", "source"]) {
    for (const result of ["failure", "cancelled", "skipped", ""]) {
      writeFileSync(path, JSON.stringify({ ...needs, [job]: { ...needs[job], result } }));
      assert.notEqual(run(["prerequisites", path]).status, 0, `${job}: ${result}`);
    }
    writeFileSync(path, JSON.stringify({ ...needs, [job]: { ...needs[job], outputs: { ...needs[job]!.outputs, sha: "a".repeat(40) } } }));
    assert.notEqual(run(["prerequisites", path]).status, 0, `${job}: event SHA`);
  }
});

it("wires scan, checks and build to one immutable source and gates the release Environment", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const job = (name: string) => workflow.split(`\n  ${name}:\n`)[1]?.split(/\n  [\w-]+:\n/)[0] ?? "";
  assert.match(job("source"), /needs: \[version, autofix-apply\]/);
  for (const name of ["secret-scan", "changes", "checks", "notes"]) {
    assert.match(job(name), /needs: \[source\]/, name);
    assert.match(job(name), /ref: \$\{\{ needs.source.outputs.sha \}\}/, name);
  }
  assert.match(job("secret-scan"), /secret-scan.sh "\$range"/);
  assert.match(job("release-gate"), /needs: \[source, changes, secret-scan, checks, native-tests, android, notes\]/);
  assert.match(job("release-gate"), /release-gate.ts gate/);
  assert.doesNotMatch(job("release-gate"), /environment:|secrets\./);
  assert.match(job("release"), /needs.release-gate.result == 'success'/);
  assert.match(job("release"), /needs: \[release-gate, checks, android, notes\]/);
  assert.match(job("release"), /release-gate.ts verify/);
});
