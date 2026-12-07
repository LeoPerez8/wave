// lane.sh: permanent worktrees ("lanes") with their own install. Runs it against a temporary
// repository with its own origin, a lane root in a temporary folder and a `pnpm` that records
// its calls instead of installing.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../lane.sh", import.meta.url));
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

/** A main checkout cloned from its own origin, with an empty lane root next to it. */
const setup = ({ lanes = 8 } = {}) => {
  const dir = slash(realpathSync.native(mkdtempSync(join(tmpdir(), "wave-lane-"))));
  const origin = `${dir}/origin.git`;
  const main = `${dir}/main`;
  const root = `${dir}/w`;
  const bin = `${dir}/bin`;
  const calls = `${dir}/pnpm-calls`;
  mkdirSync(bin);
  writeFileSync(calls, "");
  writeFileSync(
    `${bin}/pnpm`,
    `#!/bin/sh
echo "$(basename "$PWD") $*" >> "${calls}"
[ -e pnpm-fails ] && exit 1
mkdir -p node_modules && echo installed > node_modules/.stub
echo "pnpm output"
`,
  );
  chmodSync(`${bin}/pnpm`, 0o755);
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, main);
  writeFileSync(`${main}/pnpm-lock.yaml`, "lockfileVersion: 1\n");
  writeFileSync(`${main}/.gitignore`, "node_modules\n");
  git(main, "add", ".");
  git(main, "commit", "-q", "-m", "first");
  git(main, "push", "-q", "origin", "main");

  const run = (...args: string[]) => {
    const result = spawnSync("bash", [script, ...args], {
      cwd: main,
      encoding: "utf8",
      windowsHide: true,
      env: {
        ...process.env,
        PATH: `${bin}${process.platform === "win32" ? ";" : ":"}${process.env.PATH}`,
        WAVE_LANE_ROOT: root,
        WAVE_LANES: String(lanes),
      },
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };
  /** The pnpm calls since the last look, as "<folder> <args>". */
  const installs = () => {
    const lines = readFileSync(calls, "utf8").split("\n").filter(Boolean);
    writeFileSync(calls, "");
    return lines;
  };
  /** Commits a new lockfile on origin's main. */
  const changeLockfile = () => {
    writeFileSync(`${main}/pnpm-lock.yaml`, `lockfileVersion: ${Date.now()}\n`);
    git(main, "commit", "-q", "-am", "lockfile");
    git(main, "push", "-q", "origin", "main");
  };
  return { dir, main, root, run, installs, changeLockfile };
};

describe("lane.sh take", () => {
  it("creates the first lane with a real install and switches it to a new branch", () => {
    const { root, run, installs, main } = setup();
    const { status, stdout, stderr } = run("take", "feat/1-a");
    assert.equal(status, 0, stderr);
    assert.equal(stdout, `${root}/lane-1\n`);
    assert.deepEqual(installs(), ["lane-1 install --frozen-lockfile"]);
    assert.equal(git(`${root}/lane-1`, "branch", "--show-current"), "feat/1-a");
    assert.equal(git(`${root}/lane-1`, "rev-parse", "HEAD"), git(main, "rev-parse", "origin/main"));
  });
});

describe("lane.sh take, refused", () => {
  it("fails with a one-line reason when every lane is taken", () => {
    const { run } = setup({ lanes: 2 });
    run("take", "feat/1-a");
    run("take", "feat/2-b");
    const { status, stdout, stderr } = run("take", "feat/3-c");
    assert.notEqual(status, 0);
    assert.equal(stdout, "");
    assert.match(stderr, /^lane\.sh: all 2 lanes are taken[^\n]*\n$/);
  });

  it("leaves the lane free when the take fails", () => {
    const { root, run, main } = setup({ lanes: 1 });
    run("take", "feat/0-z");
    run("release", "1");
    assert.notEqual(run("take", "feat/1-a", "origin/nope").status, 0);
    writeFileSync(`${main}/pnpm-fails`, "");
    writeFileSync(`${main}/pnpm-lock.yaml`, "lockfileVersion: 3\n");
    git(main, "add", "pnpm-fails", "pnpm-lock.yaml");
    git(main, "commit", "-q", "-m", "broken install");
    git(main, "push", "-q", "origin", "HEAD:refs/heads/broken");
    assert.notEqual(run("take", "feat/2-b", "origin/broken").status, 0);
    assert.equal(run("list").stdout, "lane-1  free\n");
    assert.equal(run("take", "feat/3-c").stdout, `${root}/lane-1\n`);
  });

  it("refuses a branch already checked out in a lane or another worktree", () => {
    const { run, dir, main } = setup();
    run("take", "feat/1-a");
    git(main, "worktree", "add", "-q", "-b", "feat/2-b", `${dir}/elsewhere`);
    for (const branch of ["feat/1-a", "feat/2-b", "main"]) {
      const { status, stdout, stderr } = run("take", branch);
      assert.notEqual(status, 0);
      assert.equal(stdout, "");
      assert.match(stderr, new RegExp(`${branch} is already checked out in `));
    }
  });
});

describe("lane.sh take, again", () => {
  it("reuses a released lane with no install while the lockfile is unchanged", () => {
    const { root, run, installs } = setup();
    run("take", "feat/1-a");
    run("release", "lane-1");
    installs();
    const started = Date.now();
    const { status, stdout, stderr } = run("take", "feat/2-b");
    assert.equal(status, 0, stderr);
    assert.equal(
      stdout,
      `${root}/lane-1
`,
    );
    assert.deepEqual(installs(), []);
    assert.ok(Date.now() - started < 60_000);
  });

  it("runs an offline, frozen install in that lane only after the lockfile changed", () => {
    const { root, run, installs, changeLockfile } = setup();
    run("take", "feat/1-a");
    run("take", "feat/2-b");
    run("release", `${root}/lane-1`);
    installs();
    changeLockfile();
    assert.equal(
      run("take", "feat/3-c").stdout,
      `${root}/lane-1
`,
    );
    assert.deepEqual(installs(), ["lane-1 install --frozen-lockfile --offline"]);
    run("release", "1");
    assert.equal(
      run("take", "feat/4-d").stdout,
      `${root}/lane-1
`,
    );
    assert.deepEqual(installs(), []);
  });

  it("switches to a branch that already exists instead of making it again", () => {
    const { root, run, main } = setup();
    git(main, "switch", "-q", "-c", "feat/1-a");
    git(main, "commit", "-q", "--allow-empty", "-m", "work");
    git(main, "push", "-q", "origin", "feat/1-a");
    git(main, "switch", "-q", "main");
    git(main, "branch", "-q", "-D", "feat/1-a");
    assert.equal(run("take", "feat/1-a").status, 0);
    assert.equal(git(`${root}/lane-1`, "log", "-1", "--format=%s"), "work");
  });
});

describe("lane.sh release", () => {
  it("resets the lane and frees it, keeping node_modules", () => {
    const { root, run } = setup();
    run("take", "feat/1-a");
    const lane = `${root}/lane-1`;
    writeFileSync(`${lane}/pnpm-lock.yaml`, "edited\n");
    writeFileSync(`${lane}/stray.txt`, "untracked\n");
    mkdirSync(`${lane}/apps/x/node_modules`, { recursive: true });
    writeFileSync(`${lane}/apps/x/node_modules/kept`, "");

    const { status, stderr } = run("release", "1");
    assert.equal(status, 0, stderr);
    assert.equal(git(lane, "status", "--porcelain", "--ignored=no"), "");
    assert.equal(git(lane, "branch", "--show-current"), "");
    assert.ok(existsSync(`${lane}/node_modules/.stub`));
    assert.ok(existsSync(`${lane}/apps/x/node_modules/kept`));
    assert.equal(run("take", "feat/2-b").stdout, `${lane}\n`);
  });

  it("refuses anything but a lane", () => {
    const { run } = setup();
    const { status, stderr } = run("release", "../main");
    assert.notEqual(status, 0);
    assert.match(stderr, /not a lane/);
  });
});

describe("lane.sh list", () => {
  it("prints each lane with its branch and owner, or free", () => {
    const { run } = setup({ lanes: 3 });
    process.env.WAVE_LANE_OWNER = "chat 42";
    try {
      run("take", "feat/1-a");
      run("take", "feat/2-b");
    } finally {
      delete process.env.WAVE_LANE_OWNER;
    }
    run("release", "2");
    const { status, stdout, stderr } = run("list");
    assert.equal(status, 0, stderr);
    assert.equal(stdout, "lane-1  feat/1-a  chat 42\nlane-2  free\nlane-3  free\n");
  });
});

describe("lane.sh main", () => {
  it("puts the main checkout on the newest origin/main, installing when the lockfile changed", () => {
    const { dir, main, run, installs } = setup();
    const other = `${dir}/other`;
    git(dir, "clone", "-q", `${dir}/origin.git`, other);
    writeFileSync(`${other}/pnpm-lock.yaml`, "lockfileVersion: 2\n");
    git(other, "commit", "-q", "-am", "newer");
    git(other, "push", "-q", "origin", "main");
    git(main, "switch", "-q", "-c", "stale");
    writeFileSync(`${main}/.gitignore`, "edited\n");

    const { status, stderr } = run("main");
    assert.equal(status, 0, stderr);
    assert.equal(git(main, "branch", "--show-current"), "main");
    assert.equal(git(main, "rev-parse", "HEAD"), git(other, "rev-parse", "HEAD"));
    assert.equal(git(main, "status", "--porcelain"), "");
    assert.deepEqual(installs(), ["main install --frozen-lockfile"]);

    assert.equal(run("main").status, 0);
    assert.deepEqual(installs(), []);
  });
});
