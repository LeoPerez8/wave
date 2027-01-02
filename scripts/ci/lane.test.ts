// lane.sh: permanent worktrees ("lanes") with their own install. Runs it against a temporary
// repository with its own origin, a lane root in a temporary folder and a `pnpm` that records
// its calls instead of installing. The tests run side by side, each on its own copy.
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  symlinkSync,
  copyFileSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { cleanGitEnv, exec, fixture, git, gitEnv, pathSeparator } from "./test-repo.ts";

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
  // T3 Code's CLI: a thread named in open-threads is open, any other is settled.
  writeFileSync(`${dir}/open-threads`, "");
  writeFileSync(
    `${dir}/bin/t3`,
    `#!/bin/sh
for id; do :; done
if grep -qx "$id" "${dir}/open-threads"; then settled=false; else settled=true; fi
echo "{\\"thread\\":{\\"archived\\":false,\\"settled\\":$settled}}"
`,
  );
  chmodSync(`${dir}/bin/t3`, 0o755);
  mkdirSync(dir, { recursive: true });
  await git(dir, "init", "-q", "--template=", "--bare", "-b", "main", `${dir}/origin.git`);
  await git(dir, "clone", "-q", "--template=", `${dir}/origin.git`, main);
  writeFileSync(`${main}/pnpm-lock.yaml`, "lockfileVersion: 1\n");
  writeFileSync(`${main}/.gitignore`, "node_modules\n");
  await git(main, "add", ".");
  await git(main, "commit", "-q", "-m", "first");
  await git(main, "push", "-q", "origin", "main");
});

/** Machine readings ("<free MB> <committed %> <CPU %> <free disk GB>") with room, and without. */
const ROOM = "16384 50 20 200";
const NO_ROOM = "5734 83 90 12";

/**
 * A process table ("<pid> <parent> <start> <name>") where the script (300) runs in a shell (200)
 * that an agent session (100, started at 500) runs.
 */
const AGENT_ALIVE = "1 0 1 init\n100 1 500 claude.exe\n200 100 600 bash.exe\n300 200 700 bash";
/**
 * That agent gone and its PID reused by a process started later; the script now runs under
 * another agent session (150).
 */
const AGENT_GONE =
  "1 0 1 init\n100 1 900 notepad.exe\n150 1 950 codex.exe\n200 150 960 bash.exe\n300 200 970 bash";
/**
 * The first agent session (100) still alive, while the script runs under another one (150).
 */
const OTHER_AGENT =
  "1 0 1 init\n100 1 500 claude.exe\n150 1 950 codex.exe\n200 150 960 bash.exe\n300 200 970 bash";
/**
 * The agent's claude.exe restarted between turns of its delegated T3 Code thread (100 gone, 120
 * new), while the script runs under another agent session (150).
 */
const AGENT_RESTARTED =
  "1 0 1 init\n120 1 800 claude.exe\n150 1 950 codex.exe\n200 150 960 bash.exe\n300 200 970 bash";

/**
 * A main checkout cloned from its own origin, with an empty lane root next to it. [lanes] and
 * [ceiling] lower the 8 lanes always there and the 20 at most; [readings] stand in for the
 * machine's, with no room by default.
 */
const setup = async ({ lanes = 8, ceiling = 20, readings = NO_ROOM } = {}) => {
  const dir = await fresh();
  const main = `${dir}/main`;
  const root = `${dir}/w`;
  const calls = `${dir}/pnpm-calls`;
  /** The process table the script reads; a test swaps it to end the agent session. */
  const machine = { processes: AGENT_ALIVE };
  const run = (...args: string[]) => runAs(undefined, ...args);
  const runAs = (owner: string | undefined, ...args: string[]) => runWith({ owner }, ...args);
  /** Runs as another caller: its owner, T3 Code thread or T3 CLI. */
  const runWith = (
    caller: { owner?: string | undefined; thread?: string; cli?: string },
    ...args: string[]
  ) =>
    exec("bash", [script, ...args], {
      cwd: main,
      env: {
        ...cleanGitEnv(),
        ...gitEnv,
        PATH: `${dir}/bin${pathSeparator}${process.env.PATH}`,
        WAVE_LANE_ROOT: root,
        WAVE_LANES: String(lanes),
        WAVE_LANE_CEILING: String(ceiling),
        WAVE_LANE_READINGS: readings,
        WAVE_LANE_OWNER: caller.owner,
        WAVE_LANE_PROCESSES: machine.processes,
        WAVE_LANE_SELF: "300",
        T3CODE_THREAD_ID: caller.thread ?? "thread-1",
        T3CODE_CLI_PATH: caller.cli ?? `${dir}/bin/t3`,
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
  return { dir, main, root, run, runAs, runWith, installs, changeLockfile, machine };
};

/** The owner file take wrote in [lane]'s git dir. */
const ownerFile = async (lane: string) =>
  `${await git(lane, "rev-parse", "--absolute-git-dir")}/wave-lane-owner`;

/** Commits a change on [lane]'s branch and pushes it. */
const commitIn = async (lane: string, branch: string) => {
  writeFileSync(`${lane}/work.txt`, `${Date.now()}\n`);
  await git(lane, "add", "work.txt");
  await git(lane, "commit", "-q", "-m", "work");
  await git(lane, "push", "-q", "origin", branch);
};

/** Lands [branch] on origin's main with a merge commit, as a PR does. */
const land = async (main: string, branch: string) => {
  await git(main, "fetch", "-q", "origin");
  await git(main, "merge", "-q", "--no-ff", "-m", `Merge ${branch}`, `origin/${branch}`);
  await git(main, "push", "-q", "origin", "main");
};

/** Merges [branch] into main on GitHub's side, which deletes it: [dir]'s clones aren't told. */
const landAndDelete = async (dir: string, branch: string) => {
  const github = `${dir}/github`;
  await git(dir, "clone", "-q", "--template=", `${dir}/origin.git`, github);
  await land(github, branch);
  await git(github, "push", "-q", "origin", `:${branch}`);
};

describe("lane.sh", { concurrency: true }, () => {
  describe("take", () => {
    it("commits formatted source without unused imports and protects unstaged edits", async () => {
      const { root, run } = await setup();
      const result = await run("take", "feat/hook");
      assert.equal(result.status, 0, result.stderr);
      const lane = `${root}/lane-1`;
      mkdirSync(`${lane}/.githooks`);
      const repo = new URL("../../", import.meta.url);
      const hook = `${lane}/.githooks/pre-commit`;
      copyFileSync(new URL(".githooks/pre-commit", repo), hook);
      chmodSync(hook, 0o755);
      copyFileSync(new URL(".oxlintrc.json", repo), `${lane}/.oxlintrc.json`);
      rmSync(`${lane}/node_modules`, { recursive: true });
      symlinkSync(fileURLToPath(new URL("node_modules", repo)), `${lane}/node_modules`, "junction");
      const commit = () =>
        exec("git", ["commit", "-qm", "source"], {
          cwd: lane,
          env: { ...cleanGitEnv(), ...gitEnv, GIT_CONFIG_COUNT: "0" },
        });
      writeFileSync(`${lane}/a.ts`, 'import { unused } from "./other";\nexport const a=1');
      writeFileSync(`${lane}/b.ts`, "export const b =");
      await git(lane, "add", "a.ts", "b.ts");
      const invalid = await commit();
      assert.notEqual(invalid.status, 0);
      assert.match(invalid.stderr + invalid.stdout, /b\.ts/);
      assert.equal(await git(lane, "show", ":a.ts"), "export const a = 1;");

      writeFileSync(`${lane}/b.ts`, "export const b=2");
      await git(lane, "add", "b.ts");
      const corrected = await commit();
      assert.equal(corrected.status, 0, corrected.stderr + corrected.stdout);
      assert.equal(await git(lane, "show", "HEAD:b.ts"), "export const b = 2;");

      const file = `${lane}/some file.ts`;
      writeFileSync(file, 'import { unused } from "./other";\nexport const x=1');
      await git(lane, "add", "some file.ts");
      const fixed = await commit();
      assert.equal(fixed.status, 0, fixed.stderr + fixed.stdout);
      assert.equal(await git(lane, "show", "HEAD:some file.ts"), "export const x = 1;");

      writeFileSync(file, "export const x=2");
      await git(lane, "add", "some file.ts");
      writeFileSync(file, "export const x=3");
      assert.notEqual((await commit()).status, 0);
      assert.equal(readFileSync(file, "utf8"), "export const x=3");
      assert.equal(await git(lane, "show", ":some file.ts"), "export const x=2");

      writeFileSync(file, 'import { unused } from "./other";\nexport const x:any=4');
      await git(lane, "add", "some file.ts");
      const blocked = await commit();
      assert.notEqual(blocked.status, 0);
      assert.match(blocked.stderr + blocked.stdout, /no-explicit-any/);

      assert.equal(await git(lane, "show", ":some file.ts"), "export const x: any = 4;");
      const retry = await commit();
      assert.notEqual(retry.status, 0);
      assert.match(retry.stderr + retry.stdout, /no-explicit-any/);

      await git(lane, "restore", "--staged", "some file.ts");
      writeFileSync(`${lane}/note.txt`, "note");
      await git(lane, "add", "note.txt");
      const silent = await commit();
      assert.equal(silent.status, 0);
      assert.equal(silent.stdout + silent.stderr, "");
    });

    it("creates the first lane with a real install and switches it to a new branch", async () => {
      const { root, run, installs, main } = await setup();
      const { status, stdout, stderr } = await run("take", "feat/1-a");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, `${root}/lane-1\n`);
      assert.equal(
        await git(`${root}/lane-1`, "config", "--worktree", "core.hooksPath"),
        ".githooks",
      );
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
      const { status, stdout, stderr } = await run("take", "feat/2-b");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, `${root}/lane-1\n`);
      assert.deepEqual(installs(), []);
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

      const { status, stderr } = await run("release", "1", "--force");
      assert.equal(status, 0, stderr);
      assert.equal(await git(lane, "status", "--porcelain", "--ignored=no"), "");
      assert.equal(await git(lane, "branch", "--show-current"), "");
      assert.ok(existsSync(`${lane}/node_modules/.stub`));
      assert.ok(existsSync(`${lane}/apps/x/node_modules/kept`));
      assert.equal((await run("take", "feat/2-b")).stdout, `${lane}\n`);
    });

    it("refuses a lane with changed files or unpushed commits unless forced", async () => {
      const { root, run } = await setup();
      await run("take", "feat/1-a");
      await run("take", "feat/2-b");
      writeFileSync(`${root}/lane-1/.gitignore`, "edited\n");
      writeFileSync(`${root}/lane-2/work.txt`, "work\n");
      await git(`${root}/lane-2`, "add", "work.txt");
      await git(`${root}/lane-2`, "commit", "-q", "-m", "unpushed");
      for (const [lane, branch] of [
        ["1", "feat/1-a"],
        ["2", "feat/2-b"],
      ] as const) {
        const { status, stderr } = await run("release", lane);
        assert.notEqual(status, 0);
        assert.match(
          stderr,
          new RegExp(`lane-${lane} holds changed files or commits on no remote \\(${branch}`),
        );
        assert.equal(await git(`${root}/lane-${lane}`, "branch", "--show-current"), branch);
      }
      assert.equal(readFileSync(`${root}/lane-1/.gitignore`, "utf8"), "edited\n");
      assert.equal(await git(`${root}/lane-2`, "log", "-1", "--format=%s"), "unpushed");
      assert.match(
        (await run("list")).stdout,
        /^lane-1 {2}feat\/1-a {2}active .*\nlane-2 {2}feat\/2-b {2}active /,
      );
      assert.equal((await run("release", "2", "feat/2-b", "--force")).status, 0);
      assert.match((await run("list")).stdout, /\nlane-2 {2}free\n/);
    });

    it("refuses a lane now on another branch than the one named, changing nothing", async () => {
      const { root, run, runWith, machine } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      await run("release", "1", "feat/1-a");
      // Another session takes the freed lane and starts editing.
      machine.processes = OTHER_AGENT;
      await runWith({ owner: "chat 2", thread: "thread-2" }, "take", "feat/2-b");
      writeFileSync(`${root}/lane-1/work.txt`, "theirs\n");
      machine.processes = AGENT_ALIVE;
      const { status, stderr } = await run("release", "1", "feat/1-a");
      assert.notEqual(status, 0);
      assert.match(stderr, /lane-1 is now on feat\/2-b \(feat\/2-b, chat 2\), not feat\/1-a/);
      assert.equal(readFileSync(`${root}/lane-1/work.txt`, "utf8"), "theirs\n");
      assert.equal(await git(`${root}/lane-1`, "branch", "--show-current"), "feat/2-b");
      assert.equal(readFileSync(await ownerFile(`${root}/lane-1`), "utf8"), "chat 2\n");
      // Even forced.
      assert.notEqual((await run("release", "1", "feat/1-a", "--force")).status, 0);
      assert.equal(readFileSync(`${root}/lane-1/work.txt`, "utf8"), "theirs\n");
    });

    it("refuses a lane another session still holds unless the caller names its branch", async () => {
      const { root, run, runWith, machine } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      machine.processes = OTHER_AGENT;
      const other = { thread: "thread-2" };
      const { status, stderr } = await runWith(other, "release", "1");
      assert.notEqual(status, 0);
      assert.match(stderr, /lane-1 is held by another session \(feat\/1-a/);
      assert.equal(await git(`${root}/lane-1`, "branch", "--show-current"), "feat/1-a");
      assert.equal((await runWith(other, "release", "1", "feat/1-a")).status, 0);
      assert.equal((await run("list")).stdout, "lane-1  free\n");
    });

    it("refuses a branch the lane's live holder only switched to", async () => {
      const { root, run, runWith, machine } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      await git(`${root}/lane-1`, "switch", "-q", "-c", "feat/2-b");
      machine.processes = OTHER_AGENT;
      const { status, stderr } = await runWith({ thread: "thread-2" }, "release", "1", "feat/2-b");
      assert.notEqual(status, 0);
      assert.match(stderr, /lane-1 is held by another session/);
      machine.processes = AGENT_ALIVE;
      assert.equal((await run("release", "1", "feat/2-b")).status, 0);
    });

    it("lets the same T3 Code thread release its lane after its process restarted", async () => {
      const { run, machine } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      machine.processes = AGENT_RESTARTED;
      const { status, stderr } = await run("release", "1");
      assert.equal(status, 0, stderr);
      assert.equal((await run("list")).stdout, "lane-1  free\n");
    });

    it("leaves a lane that is already free as it is", async () => {
      const { root, run } = await setup({ lanes: 1 });
      await run("take", "feat/1-a");
      await run("release", "1");
      writeFileSync(`${root}/lane-1/.gitignore`, "edited\n");
      const { status, stderr } = await run("release", "1", "--force");
      assert.equal(status, 0);
      assert.match(stderr, /lane-1 is already free/);
      assert.equal(readFileSync(`${root}/lane-1/.gitignore`, "utf8"), "edited\n");
    });

    it("refuses anything but a lane", async () => {
      const { run } = await setup();
      const { status, stderr } = await run("release", "../main");
      assert.notEqual(status, 0);
      assert.match(stderr, /not a lane/);
    });
  });

  describe("take, past the lanes always there", () => {
    it("opens the next lane while the machine has room", async () => {
      const { root, run } = await setup({ lanes: 1, readings: ROOM });
      await run("take", "feat/1-a");
      const { status, stdout, stderr } = await run("take", "feat/2-b");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, `${root}/lane-2\n`);
      assert.equal(await git(`${root}/lane-2`, "branch", "--show-current"), "feat/2-b");
    });

    it("refuses without room, naming every reading out of range", async () => {
      const { root, run } = await setup({ lanes: 1 });
      await run("take", "feat/1-a");
      const { status, stdout, stderr } = await run("take", "feat/2-b");
      assert.notEqual(status, 0);
      assert.equal(stdout, "");
      assert.equal(
        stderr,
        "lane.sh: all 1 lanes are taken and the machine has no room for another: " +
          "free memory 5.6 GB < 8 GB; committed memory 83% > 80%; CPU 90% > 70%; " +
          "free disk 12 GB < 30 GB. Release one first.\n",
      );
      assert.ok(!existsSync(`${root}/lane-2`));
    });

    it("refuses when one reading alone is out of range", async () => {
      const { run } = await setup({ lanes: 1, readings: "16384 81 20 200" });
      await run("take", "feat/1-a");
      const { status, stderr } = await run("take", "feat/2-b");
      assert.notEqual(status, 0);
      assert.match(stderr, /no room for another: committed memory 81% > 80%\. Release/);
    });

    it("never reads the machine for the lanes always there", async () => {
      const { run } = await setup({ lanes: 2, readings: "not a reading" });
      assert.equal((await run("take", "feat/1-a")).status, 0);
      assert.equal((await run("take", "feat/2-b")).status, 0);
      const { stderr } = await run("take", "feat/3-c");
      assert.match(stderr, /couldn't read the machine/);
    });

    it("takes a free lane already made before making a new one", async () => {
      const { root, run, main } = await setup({ lanes: 1, readings: ROOM });
      await run("take", "feat/1-a");
      await git(main, "worktree", "add", "-q", "--detach", `${root}/lane-3`);
      assert.equal((await run("take", "feat/2-b")).stdout, `${root}/lane-3\n`);
      assert.equal((await run("take", "feat/4-d")).stdout, `${root}/lane-2\n`);
    });

    it("stops at the most lanes there can be, with room or not", async () => {
      const { run } = await setup({ lanes: 1, ceiling: 2, readings: ROOM });
      await run("take", "feat/1-a");
      await run("take", "feat/2-b");
      const { status, stderr } = await run("take", "feat/3-c");
      assert.notEqual(status, 0);
      assert.equal(stderr, "lane.sh: all 2 lanes are taken; release one first.\n");
    });

    it("lists, syncs and releases the lanes past the base", async () => {
      const { root, run, runAs } = await setup({ lanes: 1, readings: ROOM });
      await runAs("chat 1", "take", "feat/1-a");
      await runAs("chat 2", "take", "feat/2-b");
      assert.equal(
        (await run("list")).stdout,
        "lane-1  feat/1-a  active  chat 1\nlane-2  feat/2-b  active  chat 2\n",
      );
      assert.equal((await run("sync", "2")).status, 0);
      assert.equal((await run("release", "lane-2")).status, 0);
      assert.equal((await run("list")).stdout, "lane-1  feat/1-a  active  chat 1\nlane-2  free\n");
      assert.match((await run("release", "3")).stderr, /not a lane/);
      assert.ok(!existsSync(`${root}/lane-3`));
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
      assert.equal(stdout, "lane-1  feat/1-a  active  chat 42\nlane-2  free\nlane-3  free\n");
    });
  });

  describe("holders", () => {
    it("records the agent session above the shells as the lane's holder", async () => {
      const { root, run, main } = await setup({ lanes: 1 });
      await run("take", "feat/1-a");
      const base = await git(main, "rev-parse", "origin/main");
      const gitDir = await git(`${root}/lane-1`, "rev-parse", "--absolute-git-dir");
      assert.equal(
        readFileSync(`${gitDir}/wave-lane-holder`, "utf8"),
        `100 500 ${base} thread-1\nfeat/1-a\n`,
      );
    });

    it("reuses a lane whose holder is gone and that holds no work", async () => {
      const { root, run, runAs, machine } = await setup({ lanes: 1, ceiling: 1 });
      await runAs("chat 1", "take", "feat/1-a");
      machine.processes = AGENT_GONE;
      assert.match((await run("list")).stdout, /^lane-1 {2}feat\/1-a {2}empty {2}chat 1\n$/);
      const { status, stdout, stderr } = await runAs("chat 2", "take", "feat/2-b");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, `${root}/lane-1\n`);
      assert.match(stderr, /reusing lane-1, empty \(feat\/1-a, chat 1\)/);
      assert.equal(await git(`${root}/lane-1`, "branch", "--show-current"), "feat/2-b");
      assert.equal((await run("list")).stdout, "lane-1  feat/2-b  active  chat 2\n");
    });

    it("keeps a lane active while its T3 Code thread is open, with no process left", async () => {
      const { dir, run, machine } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      writeFileSync(`${dir}/open-threads`, "thread-1\n");
      machine.processes = AGENT_GONE;
      assert.match((await run("list")).stdout, / active /);
      assert.match((await run("take", "feat/2-b")).stderr, /all 1 lanes are taken/);
      writeFileSync(`${dir}/open-threads`, "");
      assert.match((await run("list")).stdout, / empty /);
    });

    it("gives a branch back to whoever takes it from its lane once that lane's holder is gone", async () => {
      const { root, run, runAs, machine } = await setup({ lanes: 2, ceiling: 2 });
      await runAs("chat 1", "take", "feat/1-a");
      writeFileSync(`${root}/lane-1/work.txt`, "unpushed\n");
      machine.processes = AGENT_GONE;
      const { status, stdout, stderr } = await runAs("chat 2", "take", "feat/1-a");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, `${root}/lane-1\n`);
      assert.equal(readFileSync(`${root}/lane-1/work.txt`, "utf8"), "unpushed\n");
      assert.equal((await run("list")).stdout, "lane-1  feat/1-a  active  chat 2\nlane-2  free\n");
    });

    it("keeps a lane active while its delegated thread is open after its claude.exe restarted", async () => {
      const { dir, root, run, runWith, machine } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      writeFileSync(`${dir}/open-threads`, "thread-1\n");
      machine.processes = AGENT_RESTARTED;
      const other = { owner: "chat 2", thread: "thread-2" };
      assert.match((await runWith(other, "list")).stdout, /^lane-1 {2}feat\/1-a {2}active /);
      const { status, stderr } = await runWith(other, "take", "feat/2-b");
      assert.notEqual(status, 0);
      assert.match(stderr, /all 1 lanes are taken/);
      assert.equal(await git(`${root}/lane-1`, "branch", "--show-current"), "feat/1-a");
    });

    it("counts a thread it can't ask about as open", async () => {
      const { dir, run, runWith, machine } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      machine.processes = AGENT_RESTARTED;
      writeFileSync(`${dir}/bin/t3-down`, "#!/bin/sh\nexit 1\n");
      chmodSync(`${dir}/bin/t3-down`, 0o755);
      const other = { thread: "thread-2", cli: `${dir}/bin/t3-down` };
      assert.match((await runWith(other, "list")).stdout, / active /);
      assert.match((await runWith(other, "take", "feat/2-b")).stderr, /all 1 lanes are taken/);
    });

    it("never takes a free lane that still holds work", async () => {
      const { root, run, runWith, machine } = await setup({ lanes: 2, ceiling: 2 });
      await run("take", "feat/1-a");
      // Its owner file lost (as an old release did) while its agent kept editing.
      rmSync(await ownerFile(`${root}/lane-1`));
      writeFileSync(`${root}/lane-1/work.txt`, "theirs\n");
      machine.processes = OTHER_AGENT;
      const { status, stdout, stderr } = await runWith({ thread: "thread-2" }, "take", "feat/2-b");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, `${root}/lane-2\n`);
      assert.match(stderr, /skipping lane-1: nobody owns it, but it holds changed files/);
      assert.equal(readFileSync(`${root}/lane-1/work.txt`, "utf8"), "theirs\n");
      assert.equal(await git(`${root}/lane-1`, "branch", "--show-current"), "feat/1-a");
    });

    it("never reuses a lane whose holder is alive", async () => {
      const { run } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      assert.match((await run("take", "feat/2-b")).stderr, /all 1 lanes are taken/);
    });

    it("keeps a lane with changed files or unpushed commits parked", async () => {
      const { root, run, machine } = await setup({ lanes: 2, ceiling: 2 });
      await run("take", "feat/1-a");
      await run("take", "feat/2-b");
      writeFileSync(`${root}/lane-1/.gitignore`, "edited\n");
      writeFileSync(`${root}/lane-2/work.txt`, "work\n");
      await git(`${root}/lane-2`, "add", "work.txt");
      await git(`${root}/lane-2`, "commit", "-q", "-m", "unpushed");
      machine.processes = AGENT_GONE;
      assert.match(
        (await run("list")).stdout,
        /^lane-1 {2}feat\/1-a {2}parked .*\nlane-2 {2}feat\/2-b {2}parked /,
      );
      assert.match((await run("take", "feat/3-c")).stderr, /all 2 lanes are taken/);
      assert.equal(readFileSync(`${root}/lane-1/.gitignore`, "utf8"), "edited\n");
    });

    it("reuses a lane whose branch merged, even with its holder alive", async () => {
      const { root, run, main } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      await commitIn(`${root}/lane-1`, "feat/1-a");
      assert.match((await run("list")).stdout, / active /);
      await land(main, "feat/1-a");
      const { status, stderr } = await run("take", "feat/2-b");
      assert.equal(status, 0, stderr);
      assert.match(stderr, /reusing lane-1/);
    });

    it("keeps a lane whose live holder is on a detached main commit", async () => {
      const { dir, root, run, runWith, changeLockfile, machine } = await setup({
        lanes: 1,
        ceiling: 1,
      });
      await changeLockfile();
      await run("take", "feat/1-a");
      const lane = `${root}/lane-1`;
      await git(lane, "switch", "-q", "--detach", "HEAD~1");
      const old = await git(lane, "rev-parse", "HEAD");
      const other = { owner: "chat 2", thread: "thread-2" };
      const staysHeld = async () => {
        assert.match((await runWith(other, "list")).stdout, / active /);
        assert.match((await runWith(other, "take", "feat/2-b")).stderr, /all 1 lanes are taken/);
        assert.match((await runWith(other, "release", "1")).stderr, /held by another session/);
        assert.equal(await git(lane, "rev-parse", "HEAD"), old);
      };
      machine.processes = OTHER_AGENT;
      await staysHeld();
      // Its process gone, its T3 Code thread still open.
      machine.processes = AGENT_GONE;
      writeFileSync(`${dir}/open-threads`, "thread-1\n");
      await staysHeld();
    });

    it("keeps a live holder's lane after its branch merged once it moves off that branch", async () => {
      const { root, run, main } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      await commitIn(`${root}/lane-1`, "feat/1-a");
      await land(main, "feat/1-a");
      for (const to of [["--detach"], ["-c", "feat/9-z"]]) {
        await git(`${root}/lane-1`, "switch", "-q", ...to);
        assert.match((await run("take", "feat/2-b")).stderr, /all 1 lanes are taken/);
      }
    });

    it("keeps a live holder's lane whose branch only caught up with main", async () => {
      const { root, run, changeLockfile } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      await changeLockfile();
      await git(`${root}/lane-1`, "fetch", "-q", "origin");
      await git(`${root}/lane-1`, "merge", "-q", "--ff-only", "origin/main");
      assert.match((await run("list")).stdout, / active /);
      assert.match((await run("take", "feat/2-b")).stderr, /all 1 lanes are taken/);
    });

    it("keeps a live holder's lane recorded without its branch, and reuses it once the holder is gone", async () => {
      const { root, run, main, machine } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      const gitDir = await git(`${root}/lane-1`, "rev-parse", "--absolute-git-dir");
      const holder = `${gitDir}/wave-lane-holder`;
      writeFileSync(holder, `${readFileSync(holder, "utf8").split("\n")[0]}\n`);
      await commitIn(`${root}/lane-1`, "feat/1-a");
      await land(main, "feat/1-a");
      assert.match((await run("take", "feat/2-b")).stderr, /all 1 lanes are taken/);
      machine.processes = AGENT_GONE;
      assert.equal((await run("take", "feat/2-b")).status, 0);
    });

    it("leaves a lane whose holder comes back while it is being reused", async () => {
      const { dir, root, run, runWith, machine } = await setup({ lanes: 1, ceiling: 1 });
      await runWith({ owner: "chat 1" }, "take", "feat/1-a");
      machine.processes = AGENT_GONE;
      // Settled when first asked, open from then on.
      const cli = `${dir}/bin/t3-reopens`;
      writeFileSync(
        cli,
        `#!/bin/sh\n"${dir}/bin/t3" "$@"\necho thread-1 > "${dir}/open-threads"\n`,
      );
      chmodSync(cli, 0o755);
      const result = await runWith({ thread: "thread-2", cli }, "take", "feat/2-b");
      assert.notEqual(result.status, 0);
      assert.equal(await git(`${root}/lane-1`, "branch", "--show-current"), "feat/1-a");
      assert.equal((await run("list")).stdout, "lane-1  feat/1-a  active  chat 1\n");
    });

    it("reuses a lane taken before holders only once git left it alone for a day", async () => {
      const { root, run, machine } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      const gitDir = await git(`${root}/lane-1`, "rev-parse", "--absolute-git-dir");
      rmSync(`${gitDir}/wave-lane-holder`);
      machine.processes = AGENT_GONE;
      assert.match((await run("list")).stdout, / unknown /);
      assert.match((await run("take", "feat/2-b")).stderr, /all 1 lanes are taken/);
      const dayAgo = new Date(Date.now() - 25 * 3600 * 1000);
      utimesSync(`${gitDir}/logs/HEAD`, dayAgo, dayAgo);
      assert.match((await run("list")).stdout, / empty /);
      assert.equal((await run("take", "feat/2-b")).status, 0);
    });
  });

  describe("takes at the same time", () => {
    const later = { thread: "thread-2" };

    /** Waits until [file] exists. */
    const appears = async (file: string) => {
      const end = Date.now() + 60_000;
      while (!existsSync(file)) {
        assert.ok(Date.now() < end, `${file} never appeared`);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    };

    /** Lane 1 empty and lane 2 held by a live agent, with room for no other. */
    const oneEmptyLane = async () => {
      const repo = await setup({ lanes: 2, ceiling: 2 });
      await repo.run("take", "feat/1-a");
      repo.machine.processes = AGENT_GONE;
      await repo.runWith(later, "take", "feat/2-b");
      return repo;
    };

    /**
     * A T3 CLI that runs [midway] when asked for the second time, which is when a take has
     * chosen the empty lane and is about to reset it.
     */
    const midwayCli = (dir: string, midway: string) => {
      const cli = `${dir}/bin/t3-midway`;
      writeFileSync(
        cli,
        `#!/bin/sh
if [ -e "${dir}/asked" ]; then
  echo > "${dir}/midway"
  ${midway}
fi
echo > "${dir}/asked"
exec "${dir}/bin/t3" "$@"
`,
      );
      chmodSync(cli, 0o755);
      return cli;
    };

    it("gives an empty lane to one take only", async () => {
      const { dir, root, run, runWith } = await oneEmptyLane();
      // Stays midway until the second take ends, or 5 seconds when that one waits its turn.
      const cli = midwayCli(
        dir,
        `for i in 1 2 3 4 5 6 7 8 9 10; do [ -e "${dir}/second-done" ] || sleep 0.5; done`,
      );
      const first = runWith({ ...later, cli }, "take", "feat/3-c");
      await appears(`${dir}/midway`);
      const second = await runWith(later, "take", "feat/4-d");
      writeFileSync(`${dir}/second-done`, "");
      assert.equal((await first).status, 0, (await first).stderr);
      assert.match(second.stderr, /all 2 lanes are taken/);
      assert.equal(await git(`${root}/lane-1`, "branch", "--show-current"), "feat/3-c");
      assert.match((await run("list")).stdout, /^lane-1 {2}feat\/3-c {2}active /);
    });

    it("isn't blocked by a take killed midway", async () => {
      const { dir, root, runWith } = await oneEmptyLane();
      // Kills every process of lane.sh above it, the way a harness ends a tool call.
      const cli = midwayCli(
        dir,
        `pid=$PPID; pids=""
  while tr '\\0' ' ' < "/proc/$pid/cmdline" | grep -q "lane\\.sh"; do
    pids="$pids $pid"
    pid="$(awk '/^PPid:/ {print $2}' "/proc/$pid/status")"
  done
  kill -9 $pids
  exit 1`,
      );
      const killed = await runWith({ ...later, cli }, "take", "feat/3-c");
      assert.notEqual(killed.status, 0);
      assert.ok(existsSync(`${dir}/midway`));
      const { status, stdout, stderr } = await runWith(later, "take", "feat/3-c");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, `${root}/lane-1\n`);
    });

    it("finishes its own take of a branch, killed before the lane was recorded", async () => {
      const { root, run, runWith, machine, installs } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      const owner = await ownerFile(`${root}/lane-1`);
      rmSync(owner);
      rmSync(owner.replace(/owner$/, "lockfile"));
      installs();
      machine.processes = OTHER_AGENT;
      const other = await runWith(later, "take", "feat/1-a");
      assert.match(other.stderr, /feat\/1-a is already checked out in /);
      machine.processes = AGENT_ALIVE;
      const { status, stdout, stderr } = await run("take", "feat/1-a");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, `${root}/lane-1\n`);
      assert.deepEqual(installs(), ["lane-1 install --frozen-lockfile"]);
      assert.match((await run("list")).stdout, /^lane-1 {2}feat\/1-a {2}active /);
    });

    it("doesn't wait for another take's install", async () => {
      const { dir, root, run } = await setup({ lanes: 2, ceiling: 2 });
      writeFileSync(
        `${dir}/bin/pnpm`,
        `#!/bin/sh
[ "$(basename "$PWD")" = lane-1 ] || exit 0
echo > "${dir}/installing"
for i in $(seq 120); do [ -e "${dir}/second-done" ] && exit 0; sleep 0.5; done
exit 1
`,
      );
      const first = run("take", "feat/1-a");
      await appears(`${dir}/installing`);
      assert.equal((await run("take", "feat/2-b")).stdout, `${root}/lane-2\n`);
      writeFileSync(`${dir}/second-done`, "");
      assert.equal((await first).stdout, `${root}/lane-1\n`);
    });
  });

  describe("a merged branch already gone from origin", () => {
    it("releases its lane, whether or not this clone has dropped its copy", async () => {
      const { dir, main, run } = await setup({ lanes: 2 });
      for (const [lane, branch] of [
        ["1", "feat/1-a"],
        ["2", "feat/2-b"],
      ] as const) {
        await run("take", branch);
        await commitIn(`${dir}/w/lane-${lane}`, branch);
        await landAndDelete(dir, branch);
        rmSync(`${dir}/github`, { recursive: true, force: true });
      }
      // Its copy dropped while origin/main here still lacks the merge.
      await git(main, "update-ref", "-d", "refs/remotes/origin/feat/2-b");
      for (const args of [
        ["1", "feat/1-a"],
        ["2", "feat/2-b"],
      ]) {
        const { status, stderr } = await run("release", ...args);
        assert.equal(status, 0, stderr);
      }
      assert.equal((await run("list")).stdout, "lane-1  free\nlane-2  free\n");
    });

    it("reuses its lane for the next branch", async () => {
      const { dir, root, run } = await setup({ lanes: 1, ceiling: 1 });
      await run("take", "feat/1-a");
      await commitIn(`${root}/lane-1`, "feat/1-a");
      await landAndDelete(dir, "feat/1-a");
      const { status, stdout, stderr } = await run("take", "feat/2-b");
      assert.equal(status, 0, stderr);
      assert.equal(stdout, `${root}/lane-1\n`);
    });

    /** Lands a branch from the main checkout, which then has only its copy of origin's. */
    const leaveCopy = async (dir: string, branch: string) => {
      const main = `${dir}/main`;
      await git(main, "switch", "-q", "-c", branch);
      await commitIn(main, branch);
      await git(main, "switch", "-q", "main");
      await git(main, "branch", "-q", "-D", branch);
      await landAndDelete(dir, branch);
    };

    it("starts a new branch of that name from the newest main", async () => {
      const { dir, run } = await setup();
      await leaveCopy(dir, "feat/1-a");
      const { status, stdout, stderr } = await run("take", "feat/1-a");
      assert.equal(status, 0, stderr);
      assert.equal(
        await git(stdout.trim(), "rev-parse", "HEAD"),
        await git(`${dir}/github`, "rev-parse", "main"),
      );
    });

    it("doesn't block a branch named under it, for take or main", async () => {
      const { dir, main, run } = await setup();
      await leaveCopy(dir, "feat/1-a");
      const copy = await git(main, "rev-parse", "origin/feat/1-a");
      await git(`${dir}/github`, "push", "-q", "origin", "main:refs/heads/feat/1-a/part");
      const updated = await run("main");
      assert.equal(updated.status, 0, updated.stderr);
      await git(main, "update-ref", "-d", "refs/remotes/origin/feat/1-a/part");
      await git(main, "update-ref", "refs/remotes/origin/feat/1-a", copy);
      const taken = await run("take", "feat/1-a/part");
      assert.equal(taken.status, 0, taken.stderr);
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
