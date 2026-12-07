// lane.sh: permanent worktrees ("lanes") with their own install. Runs it against a temporary
// repository with its own origin, a lane root in a temporary folder and a `pnpm` that records
// its calls instead of installing. The tests run side by side, each on its own copy.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { exec, fixture, git, gitEnv, pathSeparator } from "./test-repo.ts";

const script = fileURLToPath(new URL("../lane.sh", import.meta.url));

/** The origin, the main checkout cloned from it and the pnpm stub. */
const fresh = fixture("wave-lane-", async (dir) => {
  const main = `${dir}/main`;
  mkdirSync(`${dir}/bin`, { recursive: true });
  writeFileSync(`${dir}/pnpm-calls`, "");
  writeFileSync(
    `${dir}/bin/pnpm`,
    `#!/bin/sh
echo "$(basename "$PWD") $*" >> "${dir}/pnpm-calls"
[ -e pnpm-fails ] && exit 1
mkdir -p node_modules && echo installed > node_modules/.stub
echo "pnpm output"
`,
  );
  chmodSync(`${dir}/bin/pnpm`, 0o755);
  mkdirSync(dir, { recursive: true });
  await git(dir, "init", "-q", "--template=", "--bare", "-b", "main", `${dir}/origin.git`);
  await git(dir, "clone", "-q", "--template=", `${dir}/origin.git`, main);
  writeFileSync(`${main}/pnpm-lock.yaml`, "lockfileVersion: 1\n");
  writeFileSync(`${main}/.gitignore`, "node_modules\n");
  await git(main, "add", ".");
  await git(main, "commit", "-q", "-m", "first");
  await git(main, "push", "-q", "origin", "main");
});

/** A main checkout cloned from its own origin, with an empty lane root next to it. */
const setup = async ({ lanes = 8 } = {}) => {
  const dir = await fresh();
  const main = `${dir}/main`;
  const root = `${dir}/w`;
  const calls = `${dir}/pnpm-calls`;
  const run = (...args: string[]) => runAs(undefined, ...args);
  const runAs = (owner: string | undefined, ...args: string[]) =>
    exec("bash", [script, ...args], {
      cwd: main,
      env: {
        ...process.env,
        ...gitEnv,
        PATH: `${dir}/bin${pathSeparator}${process.env.PATH}`,
        WAVE_LANE_ROOT: root,
        WAVE_LANES: String(lanes),
        WAVE_LANE_OWNER: owner,
      },
    });
  /** The pnpm calls since the last look, as "<folder> <args>". */
  const installs = () => {
    const lines = readFileSync(calls, "utf8").split("\n").filter(Boolean);
    writeFileSync(calls, "");
    return lines;
  };
  /** Commits a new lockfile on origin's main. */
  const changeLockfile = async () => {
    writeFileSync(`${main}/pnpm-lock.yaml`, `lockfileVersion: ${Date.now()}\n`);
    await git(main, "commit", "-q", "-am", "lockfile");
    await git(main, "push", "-q", "origin", "main");
  };
  return { dir, main, root, run, runAs, installs, changeLockfile };
};

describe("lane.sh", { concurrency: true }, () => {
  describe("take", () => {
    it("creates the first lane with a real install and switches it to a new branch", async () => {
      const { root, run, installs, main } = await setup();
      const { status, stdout, stderr } = await run("take", "feat/1-a");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, `${root}/lane-1\n`);
      assert.deepEqual(installs(), ["lane-1 install --frozen-lockfile"]);
      assert.equal(await git(`${root}/lane-1`, "branch", "--show-current"), "feat/1-a");
      assert.equal(
        await git(`${root}/lane-1`, "rev-parse", "HEAD"),
        await git(main, "rev-parse", "origin/main"),
      );
    });
  });

  describe("take, refused", () => {
    it("fails with a one-line reason when every lane is taken", async () => {
      const { run } = await setup({ lanes: 2 });
      await run("take", "feat/1-a");
      await run("take", "feat/2-b");
      const { status, stdout, stderr } = await run("take", "feat/3-c");
      assert.notEqual(status, 0);
      assert.equal(stdout, "");
      assert.match(stderr, /^lane\.sh: all 2 lanes are taken[^\n]*\n$/);
    });

    it("leaves the lane free when the take fails", async () => {
      const { root, run, main } = await setup({ lanes: 1 });
      await run("take", "feat/0-z");
      await run("release", "1");
      assert.notEqual((await run("take", "feat/1-a", "origin/nope")).status, 0);
      writeFileSync(`${main}/pnpm-fails`, "");
      writeFileSync(`${main}/pnpm-lock.yaml`, "lockfileVersion: 3\n");
      await git(main, "add", "pnpm-fails", "pnpm-lock.yaml");
      await git(main, "commit", "-q", "-m", "broken install");
      await git(main, "push", "-q", "origin", "HEAD:refs/heads/broken");
      assert.notEqual((await run("take", "feat/2-b", "origin/broken")).status, 0);
      assert.equal((await run("list")).stdout, "lane-1  free\n");
      assert.equal((await run("take", "feat/3-c")).stdout, `${root}/lane-1\n`);
    });

    it("refuses a branch already checked out in a lane or another worktree", async () => {
      const { run, dir, main } = await setup();
      await run("take", "feat/1-a");
      await git(main, "worktree", "add", "-q", "-b", "feat/2-b", `${dir}/elsewhere`);
      for (const branch of ["feat/1-a", "feat/2-b", "main"]) {
        const { status, stdout, stderr } = await run("take", branch);
        assert.notEqual(status, 0);
        assert.equal(stdout, "");
        assert.match(stderr, new RegExp(`${branch} is already checked out in `));
      }
    });
  });

  describe("take, again", () => {
    it("reuses a released lane with no install while the lockfile is unchanged", async () => {
      const { root, run, installs } = await setup();
      await run("take", "feat/1-a");
      await run("release", "lane-1");
      installs();
      const started = Date.now();
      const { status, stdout, stderr } = await run("take", "feat/2-b");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, `${root}/lane-1\n`);
      assert.deepEqual(installs(), []);
      assert.ok(Date.now() - started < 60_000);
    });

    it("runs an offline, frozen install in that lane only after the lockfile changed", async () => {
      const { root, run, installs, changeLockfile } = await setup();
      await run("take", "feat/1-a");
      await run("take", "feat/2-b");
      await run("release", `${root}/lane-1`);
      installs();
      await changeLockfile();
      assert.equal((await run("take", "feat/3-c")).stdout, `${root}/lane-1\n`);
      assert.deepEqual(installs(), ["lane-1 install --frozen-lockfile --offline"]);
      await run("release", "1");
      assert.equal((await run("take", "feat/4-d")).stdout, `${root}/lane-1\n`);
      assert.deepEqual(installs(), []);
    });

    it("switches to a branch that already exists instead of making it again", async () => {
      const { root, run, main } = await setup();
      await git(main, "switch", "-q", "-c", "feat/1-a");
      await git(main, "commit", "-q", "--allow-empty", "-m", "work");
      await git(main, "push", "-q", "origin", "feat/1-a");
      await git(main, "switch", "-q", "main");
      await git(main, "branch", "-q", "-D", "feat/1-a");
      assert.equal((await run("take", "feat/1-a")).status, 0);
      assert.equal(await git(`${root}/lane-1`, "log", "-1", "--format=%s"), "work");
    });
  });

  describe("release", () => {
    it("resets the lane and frees it, keeping node_modules", async () => {
      const { root, run } = await setup();
      await run("take", "feat/1-a");
      const lane = `${root}/lane-1`;
      writeFileSync(`${lane}/pnpm-lock.yaml`, "edited\n");
      writeFileSync(`${lane}/stray.txt`, "untracked\n");
      mkdirSync(`${lane}/apps/x/node_modules`, { recursive: true });
      writeFileSync(`${lane}/apps/x/node_modules/kept`, "");

      const { status, stderr } = await run("release", "1");
      assert.equal(status, 0, stderr);
      assert.equal(await git(lane, "status", "--porcelain", "--ignored=no"), "");
      assert.equal(await git(lane, "branch", "--show-current"), "");
      assert.ok(existsSync(`${lane}/node_modules/.stub`));
      assert.ok(existsSync(`${lane}/apps/x/node_modules/kept`));
      assert.equal((await run("take", "feat/2-b")).stdout, `${lane}\n`);
    });

    it("refuses anything but a lane", async () => {
      const { run } = await setup();
      const { status, stderr } = await run("release", "../main");
      assert.notEqual(status, 0);
      assert.match(stderr, /not a lane/);
    });
  });

  describe("list", () => {
    it("prints each lane with its branch and owner, or free", async () => {
      const { run, runAs } = await setup({ lanes: 3 });
      await runAs("chat 42", "take", "feat/1-a");
      await runAs("chat 42", "take", "feat/2-b");
      await run("release", "2");
      const { status, stdout, stderr } = await run("list");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, "lane-1  feat/1-a  chat 42\nlane-2  free\nlane-3  free\n");
    });
  });

  describe("main", () => {
    it("puts the main checkout on the newest origin/main, installing when the lockfile changed", async () => {
      const { dir, main, run, installs } = await setup();
      const other = `${dir}/other`;
      await git(dir, "clone", "-q", "--template=", `${dir}/origin.git`, other);
      writeFileSync(`${other}/pnpm-lock.yaml`, "lockfileVersion: 2\n");
      await git(other, "commit", "-q", "-am", "newer");
      await git(other, "push", "-q", "origin", "main");
      await git(main, "switch", "-q", "-c", "stale");
      writeFileSync(`${main}/.gitignore`, "edited\n");

      const { status, stderr } = await run("main");
      assert.equal(status, 0, stderr);
      assert.equal(await git(main, "branch", "--show-current"), "main");
      assert.equal(await git(main, "rev-parse", "HEAD"), await git(other, "rev-parse", "HEAD"));
      assert.equal(await git(main, "status", "--porcelain"), "");
      assert.deepEqual(installs(), ["main install --frozen-lockfile"]);

      assert.equal((await run("main")).status, 0);
      assert.deepEqual(installs(), []);
    });
  });
});
