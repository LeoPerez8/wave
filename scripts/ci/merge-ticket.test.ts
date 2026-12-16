// merge-ticket.sh: merges a ticket into the integration branch inside its lane. Runs it against
// a temporary repository with its own origin, a lane taken with lane.sh in a temporary lane root
// and a `pnpm` that records its calls instead of installing or typechecking. The tests run side
// by side, each on its own copy.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { copyTree, exec, fixture, git, gitEnv, pathSeparator, slash } from "./test-repo.ts";

const scripts = slash(fileURLToPath(new URL("..", import.meta.url)));

const envFor = (dir: string) => ({
  ...process.env,
  ...gitEnv,
  PATH: `${dir}/bin${pathSeparator}${process.env.PATH}`,
  WAVE_LANE_ROOT: `${dir}/w`,
  WAVE_LANES: "2",
});
const bash = (dir: string, script: string, ...args: string[]) =>
  exec("bash", [`${scripts}/${script}`, ...args], {
    cwd: `${dir}/main`,
    env: envFor(dir),
  });

/** The origin, the main checkout cloned from it and the pnpm stub. */
const bare = fixture("wave-merge-", async (dir) => {
  const main = `${dir}/main`;
  mkdirSync(`${dir}/bin`, { recursive: true });
  writeFileSync(`${dir}/pnpm-calls`, "");
  writeFileSync(
    `${dir}/bin/pnpm`,
    `#!/bin/sh
echo "$(basename "$PWD") $*" >> "${dir}/pnpm-calls"
case "$*" in *typecheck*) [ -e typecheck-fails ] && exit 1 ;; esac
mkdir -p node_modules
exit 0
`,
  );
  chmodSync(`${dir}/bin/pnpm`, 0o755);
  await git(dir, "init", "-q", "--template=", "--bare", "-b", "main", `${dir}/origin.git`);
  await git(dir, "clone", "-q", "--template=", `${dir}/origin.git`, main);
  mkdirSync(`${main}/packages/core`, { recursive: true });
  writeFileSync(`${main}/pnpm-lock.yaml`, "lockfileVersion: 1\n");
  writeFileSync(`${main}/.gitignore`, "node_modules\n");
  writeFileSync(`${main}/packages/core/a.ts`, "export const a = 1;\n");
  writeFileSync(`${main}/packages/core/package.json`, "{}\n");
  await git(main, "add", ".");
  await git(main, "commit", "-q", "-m", "first");
  await git(main, "push", "-q", "origin", "main");
});

/** The same, with lane-1 on the integration branch. */
const laned = fixture("wave-merge-lane-", async (dir) => {
  copyTree(await bare(), dir);
  assert.equal((await bash(dir, "lane.sh", "take", "feat/9-int")).status, 0);
  writeFileSync(`${dir}/pnpm-calls`, "");
});

/** A main checkout cloned from its own origin, with the integration branch `feat/9-int` in lane-1. */
const setup = async ({ takeLane = true } = {}) => {
  const dir = await (takeLane ? laned() : bare());
  const main = `${dir}/main`;
  const lane = `${dir}/w/lane-1`;
  /** The pnpm calls since the last look, as "<folder> <args>". */
  const pnpmCalls = () => {
    const lines = readFileSync(`${dir}/pnpm-calls`, "utf8").split("\n").filter(Boolean);
    writeFileSync(`${dir}/pnpm-calls`, "");
    return lines;
  };
  /** Pushes a ticket branch from the given base that writes the given files. */
  const ticket = async (branch: string, files: Record<string, string>, base = "origin/main") => {
    await git(main, "switch", "-q", "-c", branch, base);
    for (const [path, text] of Object.entries(files)) writeFileSync(`${main}/${path}`, text);
    await git(main, "add", ".");
    await git(main, "commit", "-q", "-m", branch);
    await git(main, "push", "-q", "origin", branch);
    await git(main, "switch", "-q", "--detach");
  };
  const merge = (branch: string, spec = false) =>
    bash(
      dir,
      "merge-ticket.sh",
      ...(spec ? [] : ["--non-spec"]),
      branch,
      "feat/9-int",
      `Merge ${branch}`,
    );
  const record = (command: string, ...args: string[]) =>
    bash(dir, "spec-owner.sh", command, "feat/9-int", ...args);
  const worktrees = async () =>
    (await git(main, "worktree", "list", "--porcelain")).split("\n\n").length;
  return { main, lane, ticket, merge, record, pnpmCalls, worktrees };
};

describe("merge-ticket.sh", { concurrency: true }, () => {
  it("requires a named delegate and its reported commit before merging a spec ticket", async () => {
    const { lane, ticket, merge, record, pnpmCalls } = await setup();
    const branch = "feat/1-a";
    await ticket(branch, { "packages/core/a.ts": "export const a = 2;\n" });
    const before = await git(lane, "rev-parse", "HEAD");
    const sha = await git(lane, "rev-parse", branch);
    assert.equal((await merge(branch, true)).status, 64);
    assert.equal((await record("start", "lead")).status, 0);
    assert.equal((await record("assign", branch, "lead")).status, 64);
    assert.equal((await record("assign", branch, "worker")).status, 0);
    assert.equal((await merge(branch, true)).status, 64);
    assert.equal((await record("report", branch, "worker", before)).status, 0);
    assert.equal((await merge(branch, true)).status, 64);
    assert.equal(await git(lane, "rev-parse", "HEAD"), before);
    assert.deepEqual(pnpmCalls(), []);
    assert.equal((await record("report", branch, "worker", sha)).status, 0);
    const result = await merge(branch, true);
    assert.equal(result.status, 0, result.stderr);
  });

  it("keeps running work across handoff, but requires the new coordinator to confirm the delegate", async () => {
    const { lane, ticket, merge, record } = await setup();
    const branch = "feat/1-a";
    await ticket(branch, { "packages/core/b.ts": "export const b = 2;\n" });
    const sha = await git(lane, "rev-parse", branch);
    assert.equal((await record("start", "lead")).status, 0);
    assert.equal((await record("assign", branch, "qa")).status, 0);
    assert.equal((await record("report", branch, "qa", sha)).status, 0);
    assert.equal((await record("assign", "fix/9-review", "running")).status, 0);
    const handoff = await record("start", "next");
    assert.match(handoff.stdout, /fix\/9-review.*running/);
    assert.match(handoff.stdout, new RegExp(`qa.*${sha}`));
    assert.equal((await merge(branch, true)).status, 64);
    assert.equal((await merge(branch)).status, 64);
    assert.equal((await record("assign", branch, "replacement")).status, 0);
    assert.equal((await record("report", branch, "qa", sha)).status, 64);
    assert.equal((await record("report", branch, "replacement", sha)).status, 0);
    // A new run of the same coordinator must also reconcile its handoff.
    assert.equal((await record("start", "next")).status, 0);
    assert.equal((await merge(branch, true)).status, 64);
    assert.equal((await record("assign", branch, "replacement")).status, 0);
    assert.equal((await record("report", branch, "replacement", sha)).status, 0);
    writeFileSync(`${lane}/typecheck-fails`, "");
    assert.equal((await merge(branch, true)).status, 1);
    assert.equal((await record("check", branch, sha)).status, 0);
  });

  it("records an explicit user exception for just one branch and treats the reason as data", async () => {
    const { main, lane, ticket, record, merge } = await setup();
    const branch = "fix/9-review";
    await ticket(branch, { "packages/core/b.ts": "export const b = 2;\n" });
    const sha = await git(lane, "rev-parse", branch);
    assert.equal((await record("start", "lead")).status, 0);
    assert.equal((await record("direct", branch, " ")).status, 64);
    const reason = "Owner asked me to fix $(touch unexpected) in the review";
    assert.equal((await record("direct", branch, reason)).status, 0);
    assert.equal((await record("report", branch, "lead", sha)).status, 0);
    assert.ok((await record("list")).stdout.includes(reason));
    assert.equal((await record("check", "fix/9-other", sha)).status, 64);
    const result = await merge(branch, true);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(await git(main, "status", "--porcelain"), "");
    assert.equal(await git(lane, "status", "--porcelain"), "");
  });

  it("merges in the integration lane, typechecks the touched packages and pushes, with no worktree", async () => {
    const { main, lane, ticket, merge, pnpmCalls, worktrees } = await setup();
    await ticket("feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
    const count = await worktrees();

    const { status, stderr } = await merge("feat/1-a");
    assert.equal(status, 0, stderr);
    await git(main, "fetch", "-q", "origin");
    assert.equal(
      await git(main, "rev-parse", "origin/feat/9-int"),
      await git(lane, "rev-parse", "HEAD"),
    );
    assert.equal((await git(lane, "log", "-1", "--format=%s %P")).split(" ").length, 4);
    assert.equal(await git(lane, "log", "-1", "--format=%s"), "Merge feat/1-a");
    assert.deepEqual(pnpmCalls(), ["lane-1 -s --filter ...{./packages/core} run typecheck"]);
    assert.equal(await worktrees(), count);
  });

  it("typechecks nothing when the merge touched only notes outside the packages", async () => {
    const { ticket, merge, pnpmCalls } = await setup();
    await ticket("feat/1-a", { "packages/core/notes.md": "# Notes\n" });
    assert.equal((await merge("feat/1-a")).status, 0);
    assert.deepEqual(pnpmCalls(), []);
  });

  it("lands two merges started together, one after the other", async () => {
    const { main, ticket, merge } = await setup();
    await ticket("feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
    await ticket("feat/2-b", { "packages/core/b.ts": "export const b = 2;\n" });

    const results = await Promise.all([merge("feat/1-a"), merge("feat/2-b")]);
    assert.deepEqual(
      results.map((result) => result.status),
      [0, 0],
      results.map((result) => result.stderr).join("\n"),
    );
    await git(main, "fetch", "-q", "origin");
    for (const branch of ["feat/1-a", "feat/2-b"])
      await git(main, "merge-base", "--is-ancestor", `origin/${branch}`, "origin/feat/9-int");
  });

  it("starts a dependent ticket from the integration tip after its blocker lands", async () => {
    const { main, lane, ticket, merge, record } = await setup();
    assert.equal((await record("start", "coordinator")).status, 0);
    assert.equal((await record("assign", "feat/1-a", "first")).status, 0);
    await ticket("feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
    const first = await git(main, "rev-parse", "feat/1-a");
    assert.equal((await record("report", "feat/1-a", "first", first)).status, 0);
    assert.equal((await merge("feat/1-a", true)).status, 0);
    await git(main, "fetch", "-q", "origin");

    assert.equal((await record("assign", "feat/2-b", "second")).status, 0);
    await ticket(
      "feat/2-b",
      { "packages/core/b.ts": "export const b = 2;\n" },
      "origin/feat/9-int",
    );
    const dependentBase = await git(main, "rev-parse", "feat/2-b^");
    assert.equal(dependentBase, await git(main, "rev-parse", "origin/feat/9-int"));
    const second = await git(main, "rev-parse", "feat/2-b");
    assert.equal((await record("report", "feat/2-b", "second", second)).status, 0);
    assert.equal((await merge("feat/2-b", true)).status, 0);

    const integrated = await git(lane, "rev-parse", "HEAD");
    await git(main, "fetch", "-q", "origin");
    for (const branch of ["feat/1-a", "feat/2-b"])
      await git(main, "merge-base", "--is-ancestor", `origin/${branch}`, integrated);
    assert.equal(await git(lane, "show", "--format=%s", "--no-patch", "HEAD"), "Merge feat/2-b");
  });

  it("installs in the lane only when the merge changed the lockfile", async () => {
    const { ticket, merge, pnpmCalls } = await setup();
    await ticket("feat/1-a", { "pnpm-lock.yaml": "lockfileVersion: 2\n" });
    assert.equal((await merge("feat/1-a")).status, 0);
    assert.deepEqual(pnpmCalls(), [
      "lane-1 install --frozen-lockfile --offline",
      "lane-1 -s typecheck",
    ]);
  });

  it("leaves the lane as it was and pushes nothing on a conflict", async () => {
    const { main, lane, ticket, merge, pnpmCalls } = await setup();
    await ticket("feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
    await ticket("feat/2-b", { "packages/core/a.ts": "export const a = 3;\n" });
    assert.equal((await merge("feat/1-a")).status, 0);
    const head = await git(lane, "rev-parse", "HEAD");
    pnpmCalls();

    const { status, stderr } = await merge("feat/2-b");
    assert.equal(status, 2);
    assert.match(stderr, /packages\/core\/a\.ts/);
    assert.equal(await git(lane, "rev-parse", "HEAD"), head);
    assert.equal(await git(lane, "status", "--porcelain"), "");
    await git(main, "fetch", "-q", "origin");
    assert.equal(await git(main, "rev-parse", "origin/feat/9-int"), head);
    assert.deepEqual(pnpmCalls(), []);
  });

  it("undoes the merge and pushes nothing when the typecheck fails", async () => {
    const { main, lane, ticket, merge } = await setup();
    await ticket("feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
    const head = await git(lane, "rev-parse", "HEAD");
    writeFileSync(`${lane}/typecheck-fails`, "");

    assert.equal((await merge("feat/1-a")).status, 1);
    assert.equal(await git(lane, "rev-parse", "HEAD"), head);
    assert.equal(await git(main, "ls-remote", "origin", "feat/9-int"), "");
  });

  it("asks for a lane when none has the integration branch checked out", async () => {
    const { ticket, merge, worktrees } = await setup({ takeLane: false });
    await ticket("feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
    const { status, stderr } = await merge("feat/1-a");
    assert.equal(status, 64);
    assert.match(stderr, /scripts\/lane\.sh take feat\/9-int/);
    assert.equal(await worktrees(), 1);
  });
});
