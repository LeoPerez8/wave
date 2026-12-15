import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";
import { exec, fixture, git, gitEnv, slash } from "./test-repo.ts";

const checker = slash(fileURLToPath(new URL("./gate-before-merge.ts", import.meta.url)));
const fresh = fixture("wave-gate-before-merge-", async (dir) => {
  mkdirSync(dir, { recursive: true });
  await git(dir, "init", "-q", "--bare", "-b", "main", `${dir}/origin.git`);
  await git(dir, "init", "-q", "-b", "main");
  await git(dir, "remote", "add", "origin", `${dir}/origin.git`);
  writeFileSync(`${dir}/base.txt`, "base\n");
  await git(dir, "add", ".");
  await git(dir, "commit", "-qm", "base");
  await git(dir, "push", "-qu", "origin", "main");
  await git(dir, "switch", "-qc", "feat/check");
  writeFileSync(`${dir}/candidate.txt`, "candidate\n");
  await git(dir, "add", ".");
  await git(dir, "commit", "-qm", "candidate");
  await git(dir, "push", "-qu", "origin", "feat/check");
});

describe("immediate pre-merge gate check", () => {
  it("accepts only a passing proof for the current candidate, base and recomputed merge tree", async (t) => {
    const dir = await fresh();
    const common = await git(dir, "rev-parse", "--git-common-dir");
    const proofDir = `${dir}/${common}/wave-gate-proofs/local-merge`;
    mkdirSync(proofDir, { recursive: true });
    const proofPath = `${proofDir}/feat_check.json`;
    const candidate = await git(dir, "rev-parse", "HEAD");
    const base = await git(dir, "rev-parse", "origin/main");
    const tree = (await git(dir, "merge-tree", "--write-tree", candidate, base)).split("\n")[0];
    const save = (value: unknown) => writeFileSync(proofPath, JSON.stringify(value));
    const run = () =>
      exec(process.execPath, [checker, "feat/check"], {
        cwd: dir,
        env: { ...process.env, ...gitEnv },
      });
    save({ version: 1, branch: "feat/check", candidate, base, tree, passed: true });
    const passed = await run();
    assert.equal(passed.status, 0, passed.stdout + passed.stderr);
    assert.match(passed.stdout, /passed at/);

    save({ version: 1, branch: "feat/check", candidate, base, tree: "0".repeat(40), passed: true });
    assert.notEqual((await run()).status, 0, "stale tree proof must fail");
    save({ version: 1, branch: "feat/check", candidate, base, tree, passed: false });
    assert.notEqual((await run()).status, 0, "failed gate proof must fail");
    save({ version: 1, branch: "feat/check", candidate, base, tree, passed: true });
    await git(dir, "--git-dir", `${dir}/origin.git`, "update-ref", "refs/heads/main", candidate);
    const advanced = await run();
    assert.notEqual(advanced.status, 0, "new remote main must invalidate the gate proof");
    assert.match(advanced.stderr, /origin\/main changed/);
  });

  it("rejects a missing proof", async () => {
    const dir = await fresh();
    const result = await exec(process.execPath, [checker, "feat/check"], {
      cwd: dir,
      env: { ...process.env, ...gitEnv },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /ENOENT|missing|invalid/);
  });
});
