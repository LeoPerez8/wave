// For lane.sh's tests (lane-*.test.ts): a temporary repository with its own origin, a lane root
// in a temporary folder and a `pnpm` that records its calls instead of installing. The tests are
// split over files so their repositories are built in parallel processes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../lane.sh", import.meta.url));
const slash = (path: string) => path.replaceAll("\\", "/");

export const git = (cwd: string, ...args: string[]) => {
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
export const setup = ({ lanes = 8 } = {}) => {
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
