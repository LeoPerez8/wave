// merge-ticket.sh: merges a ticket into the integration branch inside its lane. Runs it against
// a temporary repository with its own origin, a lane taken with lane.sh in a temporary lane root
// and a `pnpm` that records its calls instead of installing or typechecking. The tests run side
// by side, each on its own copy.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const bashTimed = (dir: string, seconds: number, script: string, ...args: string[]) =>
  exec("bash", ["-c", `timeout ${seconds} bash "$@"`, "timed", `${scripts}/${script}`, ...args], {
    cwd: `${dir}/main`,
    env: envFor(dir),
  });
const waitForFile = async (path: string, timeoutMs = 5000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(path)) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`timed out waiting for ${path}`);
};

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

/** Pushes a ticket branch from the given base that writes the given files. */
const pushTicket = async (
  main: string,
  branch: string,
  files: Record<string, string>,
  base = "origin/main",
) => {
  await git(main, "switch", "-q", "-c", branch, base);
  for (const [path, text] of Object.entries(files)) writeFileSync(`${main}/${path}`, text);
  await git(main, "add", ".");
  await git(main, "commit", "-q", "-m", branch);
  await git(main, "push", "-q", "origin", branch);
  await git(main, "switch", "-q", "--detach");
};

// Reuse the first push and its remote refs. Each merge still runs against a private copy.
const ticketed = fixture("wave-merge-ticket-", async (dir) => {
  copyTree(await laned(), dir);
  await pushTicket(`${dir}/main`, "feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
});

/** A main checkout cloned from its own origin, with the integration branch `feat/9-int` in lane-1. */
const setup = async (makeRepo = laned) => {
  const dir = await makeRepo();
  const main = `${dir}/main`;
  const lane = `${dir}/w/lane-1`;
  /** The pnpm calls since the last look, as "<folder> <args>". */
  const pnpmCalls = () => {
    const lines = readFileSync(`${dir}/pnpm-calls`, "utf8").split("\n").filter(Boolean);
    writeFileSync(`${dir}/pnpm-calls`, "");
    return lines;
  };
  const ticket = (branch: string, files: Record<string, string>, base?: string) =>
    pushTicket(main, branch, files, base);
  const merge = (branch: string) =>
    bash(dir, "merge-ticket.sh", branch, "feat/9-int", `Merge ${branch}`);
  const worktrees = async () =>
    (await git(main, "worktree", "list", "--porcelain")).split("\n\n").length;
  return { dir, main, lane, ticket, merge, pnpmCalls, worktrees };
};

describe("merge-ticket.sh", { concurrency: true }, () => {
  it("merges in the integration lane, typechecks the touched packages and pushes, with no worktree", async () => {
    const { main, lane, merge, pnpmCalls, worktrees } = await setup(ticketed);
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
    const { main, ticket, merge } = await setup(ticketed);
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
    const { main, lane, ticket, merge } = await setup(ticketed);
    assert.equal((await merge("feat/1-a")).status, 0);
    await git(main, "fetch", "-q", "origin");

    await ticket(
      "feat/2-b",
      { "packages/core/b.ts": "export const b = 2;\n" },
      "origin/feat/9-int",
    );
    const dependentBase = await git(main, "rev-parse", "feat/2-b^");
    assert.equal(dependentBase, await git(main, "rev-parse", "origin/feat/9-int"));
    assert.equal((await merge("feat/2-b")).status, 0);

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
    const { main, lane, ticket, merge, pnpmCalls } = await setup(ticketed);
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
    const { main, lane, merge } = await setup(ticketed);
    const head = await git(lane, "rev-parse", "HEAD");
    writeFileSync(`${lane}/typecheck-fails`, "");

    assert.equal((await merge("feat/1-a")).status, 1);
    assert.equal(await git(lane, "rev-parse", "HEAD"), head);
    assert.equal(await git(main, "ls-remote", "origin", "feat/9-int"), "");
  });

  it("merges a ticket already gone from origin, from its local branch or this clone's copy", async () => {
    const { main, lane, ticket, merge } = await setup(ticketed);
    await ticket("feat/2-b", { "packages/core/b.ts": "export const b = 2;\n" });
    const origin = `${main}/../origin.git`;
    // Deleted on GitHub: this clone keeps its copies. Then one is dropped, and one local branch.
    for (const branch of ["feat/1-a", "feat/2-b"])
      await git(origin, "update-ref", "-d", `refs/heads/${branch}`);
    await git(main, "update-ref", "-d", "refs/remotes/origin/feat/1-a");
    await git(main, "branch", "-q", "-D", "feat/2-b");

    for (const branch of ["feat/1-a", "feat/2-b"]) {
      const { status, stderr } = await merge(branch);
      assert.equal(status, 0, stderr);
    }
    assert.equal(
      await git(origin, "rev-parse", "feat/9-int"),
      await git(lane, "rev-parse", "HEAD"),
    );
    assert.equal(readFileSync(`${lane}/packages/core/a.ts`, "utf8").trim(), "export const a = 2;");
    assert.equal(readFileSync(`${lane}/packages/core/b.ts`, "utf8").trim(), "export const b = 2;");
  });

  it("merges when the integration branch is the one gone from origin", async () => {
    const { main, lane, ticket, merge } = await setup(ticketed);
    await ticket("feat/2-b", { "packages/core/b.ts": "export const b = 2;\n" });
    assert.equal((await merge("feat/1-a")).status, 0);
    const origin = `${main}/../origin.git`;
    await git(origin, "update-ref", "-d", "refs/heads/feat/9-int");
    const { status, stderr } = await merge("feat/2-b");
    assert.equal(status, 0, stderr);
    assert.equal(
      await git(origin, "rev-parse", "feat/9-int"),
      await git(lane, "rev-parse", "HEAD"),
    );
  });

  it("asks for a lane when none has the integration branch checked out", async () => {
    const { ticket, merge, worktrees } = await setup(bare);
    await ticket("feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
    const { status, stderr } = await merge("feat/1-a");
    assert.equal(status, 64);
    assert.match(stderr, /scripts\/lane\.sh take feat\/9-int/);
    assert.equal(await worktrees(), 1);
  });

  it("ignores a lock left behind by a merge process that is gone", async () => {
    const { dir, lane, merge } = await setup(ticketed);
    const gitDir = await git(lane, "rev-parse", "--absolute-git-dir");
    // A killed older merge left its lock directory; a stale owner file is ignored too.
    mkdirSync(`${gitDir}/wave-merge.lock`, { recursive: true });
    writeFileSync(`${gitDir}/wave-merge.lock/owner`, "999999 0\n");
    const result = await bashTimed(
      dir,
      20,
      "merge-ticket.sh",
      "feat/1-a",
      "feat/9-int",
      "Merge feat/1-a",
    );
    assert.notEqual(result.status, 124, "the merge waited on a stale lock");
    assert.equal(result.status, 0, result.stderr);
  });

  it("never overlaps when a lock directory disappears during a merge", async () => {
    const { dir, lane, ticket, merge, pnpmCalls } = await setup(ticketed);
    await ticket("feat/2-b", { "packages/core/b.ts": "export const b = 2;\n" });
    writeFileSync(
      `${dir}/bin/pnpm`,
      `#!/bin/sh\necho "$(basename "$PWD") $*" >> "${dir}/pnpm-calls"\nif [ -e typecheck-hold ]; then\n  : > typecheck-started\n  while [ -e typecheck-hold ]; do sleep 0.05; done\nfi\nmkdir -p node_modules\nexit 0\n`,
    );
    chmodSync(`${dir}/bin/pnpm`, 0o755);
    writeFileSync(`${lane}/typecheck-hold`, "");
    const first = merge("feat/1-a");
    let second: ReturnType<typeof merge> | undefined;
    let beforeRelease: string[] = [];
    const calls = () => readFileSync(`${dir}/pnpm-calls`, "utf8").split("\n").filter(Boolean);
    try {
      await waitForFile(`${lane}/typecheck-started`);
      const gitDir = await git(lane, "rev-parse", "--absolute-git-dir");
      rmSync(`${gitDir}/wave-merge.lock`, { recursive: true, force: true });
      second = merge("feat/2-b");
      // Wait long enough for a second merge to reach its own typecheck if it got in.
      const deadline = Date.now() + 2500;
      while (Date.now() < deadline && calls().length < 2)
        await new Promise((resolve) => setTimeout(resolve, 50));
      beforeRelease = calls();
    } finally {
      rmSync(`${lane}/typecheck-hold`, { force: true });
      await first;
      if (second) await second;
    }
    const [one, two] = await Promise.all([first, second!]);
    assert.equal(
      beforeRelease.length,
      1,
      `a second merge ran while the first held the lock: ${beforeRelease.join(" | ")}`,
    );
    assert.deepEqual([one.status, two.status], [0, 0], `${one.stderr}\n${two.stderr}`);
    assert.equal(pnpmCalls().length, 2);
  });
});
