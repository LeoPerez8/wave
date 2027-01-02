// For the tests that run a repo script (lane.sh, merge-ticket.sh) against temporary
// repositories: an async spawn, so a file's tests run side by side instead of one after another,
// and copies of one repository a file builds once, with the paths inside moved to the copy, so no
// test pays for its own `git init`, clones and pushes.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  chmodSync,
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { fixtureShell } from "./test-shell.ts";

export const slash = (path: string) => path.replaceAll("\\", "/");
export const pathSeparator = process.platform === "win32" ? ";" : ":";

/** Git's identity, and none of its background work: no hooks, maintenance or fsync. */
export const gitEnv: Record<string, string> = {
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
  GIT_CONFIG_COUNT: "4",
  GIT_CONFIG_KEY_0: "core.hooksPath",
  GIT_CONFIG_VALUE_0: "",
  GIT_CONFIG_KEY_1: "maintenance.auto",
  GIT_CONFIG_VALUE_1: "false",
  GIT_CONFIG_KEY_2: "gc.auto",
  GIT_CONFIG_VALUE_2: "0",
  GIT_CONFIG_KEY_3: "core.fsync",
  GIT_CONFIG_VALUE_3: "none",
};

/** Process environment without inherited git variables, which a git hook sets to the real repo. */
export const cleanGitEnv = (env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !/^GIT_/i.test(name)));

type Result = { status: number | null; stdout: string; stderr: string };

/** Runs a program to its end, hidden, and gives back its exit code and output. */
export const exec = (
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv },
): Promise<Result> =>
  new Promise((resolve, reject) => {
    const child = spawn(
      command === "bash" ? fixtureShell(options.env ?? process.env) : command,
      args,
      {
        cwd: options.cwd,
        env: options.env ?? { ...cleanGitEnv(), ...gitEnv },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (text: string) => (stdout += text));
    child.stderr.setEncoding("utf8").on("data", (text: string) => (stderr += text));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });

/** Runs git in a folder, fails the test when it fails, and gives back its trimmed output. */
export const git = async (cwd: string, ...args: string[]) => {
  const result = await exec("git", args, { cwd });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
};

/** A new temporary folder, removed when the file's tests end. */
const tempDir = (prefix: string) => {
  const dir = slash(realpathSync.native(mkdtempSync(join(tmpdir(), prefix))));
  after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/**
 * Copies a folder built at `from` to `to`, and writes `to` in place of `from` in every small file
 * that names it outside git's object store: git's config, a worktree's links, the stubs.
 */
export const copyTree = (from: string, to: string) => {
  cpSync(from, to, { recursive: true });
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name !== "objects" && entry.name !== "node_modules") visit(path);
        continue;
      }
      const { size, mode } = statSync(path);
      if (!entry.isFile() || size >= 65_536) continue;
      const text = readFileSync(path, "latin1");
      if (!text.includes(from)) continue;
      // Windows can't open a hidden file (a worktree's .git) for writing, but can replace it. The
      // copy keeps the mode: a stub that lost its execute bit would let the real program run.
      rmSync(path);
      writeFileSync(path, text.replaceAll(from, to), "latin1");
      chmodSync(path, mode);
    }
  };
  visit(to);
};

/**
 * A fixture made once per file and copied for each test: `build(dir)` makes it in a folder of
 * its own, and each call gives a fresh copy's folder.
 */
export const fixture = (prefix: string, build: (dir: string) => Promise<void>) => {
  const base = tempDir(prefix);
  let built: Promise<void> | undefined;
  let count = 0;
  return async () => {
    built ??= build(`${base}/template`);
    await built;
    const dir = `${base}/${++count}`;
    copyTree(`${base}/template`, dir);
    return dir;
  };
};
