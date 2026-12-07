// merge-ticket.sh: merges a ticket into the integration branch inside its lane. Runs it against
// a temporary repository with its own origin, a lane taken with lane.sh in a temporary lane root
// and a `pnpm` that records its calls instead of installing or typechecking.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const scripts = fileURLToPath(new URL("..", import.meta.url));
const slash = (path: string) => path.replaceAll("\\", "/");

const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync("git", ["-c", "core.hooksPath=", ...args], {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};

// Every test starts from a copy of one repository made once, at the same path, so the paths git
// keeps in it (the lane's worktree) stay right and no test pays for its own init, clone and take.
const base = slash(realpathSync.native(mkdtempSync(join(tmpdir(), "wave-merge-"))));
const dir = `${base}/repo`;
const origin = `${dir}/origin.git`;
const main = `${dir}/main`;
const root = `${dir}/w`;
const lane = `${root}/lane-1`;
const bin = `${dir}/bin`;
const calls = `${dir}/pnpm-calls`;
const env = {
  ...process.env,
  PATH: `${bin}${process.platform === "win32" ? ";" : ":"}${process.env.PATH}`,
  WAVE_LANE_ROOT: root,
  WAVE_LANES: "2",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};
after(() => rmSync(base, { recursive: true, force: true }));

const bash = (script: string, ...args: string[]) => {
  const result = spawnSync("bash", [`${slash(scripts)}/${script}`, ...args], {
    cwd: main,
    encoding: "utf8",
    windowsHide: true,
    env,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

/** Copies of the repository before and after lane-1 took the integration branch. */
const snapshots = { bare: `${base}/bare`, laned: `${base}/laned` };
const build = () => {
  mkdirSync(bin, { recursive: true });
  writeFileSync(calls, "");
  writeFileSync(
    `${bin}/pnpm`,
    `#!/bin/sh
echo "$(basename "$PWD") $*" >> "${calls}"
case "$*" in *typecheck*) [ -e typecheck-fails ] && exit 1 ;; esac
mkdir -p node_modules
exit 0
`,
  );
  chmodSync(`${bin}/pnpm`, 0o755);
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, main);
  mkdirSync(`${main}/packages/core`, { recursive: true });
  writeFileSync(`${main}/pnpm-lock.yaml`, "lockfileVersion: 1\n");
  writeFileSync(`${main}/.gitignore`, "node_modules\n");
  writeFileSync(`${main}/packages/core/a.ts`, "export const a = 1;\n");
  git(main, "add", ".");
  git(main, "commit", "-q", "-m", "first");
  git(main, "push", "-q", "origin", "main");
  cpSync(dir, snapshots.bare, { recursive: true });
  assert.equal(bash("lane.sh", "take", "feat/9-int").status, 0);
  writeFileSync(calls, "");
  cpSync(dir, snapshots.laned, { recursive: true });
};

/** The pnpm calls since the last look, as "<folder> <args>". */
const pnpmCalls = () => {
  const lines = readFileSync(calls, "utf8").split("\n").filter(Boolean);
  writeFileSync(calls, "");
  return lines;
};

/** Pushes a ticket branch off main that writes the given files. */
const ticket = (branch: string, files: Record<string, string>) => {
  git(main, "switch", "-q", "-c", branch, "origin/main");
  for (const [path, text] of Object.entries(files)) writeFileSync(`${main}/${path}`, text);
  git(main, "add", ".");
  git(main, "commit", "-q", "-m", branch);
  git(main, "push", "-q", "origin", branch);
  git(main, "switch", "-q", "--detach");
};
const merge = (branch: string) => bash("merge-ticket.sh", branch, "feat/9-int", `Merge ${branch}`);
const worktrees = () => git(main, "worktree", "list", "--porcelain").split("\n\n").length;

/** A main checkout cloned from its own origin, with the integration branch `feat/9-int` in lane-1. */
const setup = ({ takeLane = true } = {}) => {
  if (!existsSync(snapshots.laned)) build();
  rmSync(dir, { recursive: true, force: true });
  cpSync(takeLane ? snapshots.laned : snapshots.bare, dir, { recursive: true });
  pnpmCalls();
};

describe("merge-ticket.sh", () => {
  it("merges in the integration lane, typechecks the touched packages and pushes, with no worktree", () => {
    setup();
    ticket("feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
    const before = git(lane, "rev-parse", "HEAD");
    const count = worktrees();

    const { status, stderr } = merge("feat/1-a");
    assert.equal(status, 0, stderr);
    git(main, "fetch", "-q", "origin");
    assert.equal(git(main, "rev-parse", "origin/feat/9-int"), git(lane, "rev-parse", "HEAD"));
    assert.equal(git(lane, "log", "-1", "--format=%s %P").split(" ").length, 4);
    assert.equal(git(lane, "log", "-1", "--format=%s"), "Merge feat/1-a");
    assert.deepEqual(pnpmCalls(), [
      `lane-1 -s --filter ...[${before}] --changed-files-ignore-pattern **/*.md run typecheck`,
    ]);
    assert.equal(worktrees(), count);
  });

  it("installs in the lane only when the merge changed the lockfile", () => {
    setup();
    ticket("feat/1-a", { "pnpm-lock.yaml": "lockfileVersion: 2\n" });
    assert.equal(merge("feat/1-a").status, 0);
    assert.deepEqual(pnpmCalls(), [
      "lane-1 install --frozen-lockfile --offline",
      "lane-1 -s typecheck",
    ]);
  });

  it("leaves the lane as it was and pushes nothing on a conflict", () => {
    setup();
    ticket("feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
    ticket("feat/2-b", { "packages/core/a.ts": "export const a = 3;\n" });
    assert.equal(merge("feat/1-a").status, 0);
    const head = git(lane, "rev-parse", "HEAD");
    pnpmCalls();

    const { status, stderr } = merge("feat/2-b");
    assert.equal(status, 2);
    assert.match(stderr, /packages\/core\/a\.ts/);
    assert.equal(git(lane, "rev-parse", "HEAD"), head);
    assert.equal(git(lane, "status", "--porcelain"), "");
    git(main, "fetch", "-q", "origin");
    assert.equal(git(main, "rev-parse", "origin/feat/9-int"), head);
    assert.deepEqual(pnpmCalls(), []);
  });

  it("undoes the merge and pushes nothing when the typecheck fails", () => {
    setup();
    ticket("feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
    const head = git(lane, "rev-parse", "HEAD");
    writeFileSync(`${lane}/typecheck-fails`, "");

    assert.equal(merge("feat/1-a").status, 1);
    assert.equal(git(lane, "rev-parse", "HEAD"), head);
    assert.equal(git(main, "ls-remote", "origin", "feat/9-int"), "");
  });

  it("asks for a lane when none has the integration branch checked out", () => {
    setup({ takeLane: false });
    ticket("feat/1-a", { "packages/core/a.ts": "export const a = 2;\n" });
    const { status, stderr } = merge("feat/1-a");
    assert.equal(status, 64);
    assert.match(stderr, /scripts\/lane\.sh take feat\/9-int/);
    assert.equal(worktrees(), 1);
  });
});
