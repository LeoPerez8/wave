// Disposable copies of a commit, the only place a bug is ever written. They live in the system's
// temporary folder, outside every worktree, and a later round removes what a crash left.
import { execFile, execFileSync, spawn } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, posix } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";

const PREFIX = "wave-ci-quality-";
/** Longer than any round, so a folder this old is left over even if its process id is in use. */
const ABANDONED = 3 * 3_600_000;

// The same line ends on every machine, or a bug's place in its file would depend on it.
const CLONE = ["clone", "-q", "--shared", "--no-checkout", "-c", "core.autocrlf=false"];

/**
 * The environment for git here. A git hook sets variables such as GIT_DIR, and they would lead a
 * command meant for a copy to the real repository.
 */
export const GIT_ENVIRONMENT: NodeJS.ProcessEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)),
);

/** The lines kept of what a failed test says. */
const MAX_SAID = 25;

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

const remove = (dir: string): Promise<void> =>
  rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

/** Removes the copies of rounds that are no longer running. */
const removeLeftovers = async (): Promise<void> => {
  for (const name of readdirSync(tmpdir())) {
    const pid = name.startsWith(PREFIX) ? Number(name.slice(PREFIX.length).split("-")[0]) : NaN;
    const dir = join(tmpdir(), name);
    try {
      if (pid > 0 && (!isRunning(pid) || Date.now() - statSync(dir).mtimeMs > ABANDONED))
        await remove(dir);
    } catch {
      // Something still holds it open; the next round tries again.
    }
  }
};

/**
 * What a test in a copy may see. A script with a bug in it could do anything, so it gets no login,
 * no gh or adb, no git over the network, and a home of its own.
 */
const environment = (dir: string, packages: string, deadline: number): NodeJS.ProcessEnv => {
  const git = execFileSync("git", ["--exec-path"], {
    encoding: "utf8",
    windowsHide: true,
    env: GIT_ENVIRONMENT,
  }).trim();
  const gitRoot = join(git, "..", "..", "..");
  const programs =
    process.platform === "win32"
      ? [
          join(gitRoot, "cmd"),
          join(gitRoot, "bin"),
          join(gitRoot, "usr", "bin"),
          join(process.env["SystemRoot"] ?? "C:/Windows", "System32"),
        ]
      : ["/usr/local/bin", "/usr/bin", "/bin"];
  const kept = ["SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "OS"];
  const home = join(dir, "home");
  const temp = join(dir, "temp");
  for (const folder of [home, temp]) mkdirSync(folder);
  return {
    ...Object.fromEntries(kept.map((name) => [name, process.env[name]])),
    PATH: [dirname(process.execPath), ...programs].join(delimiter),
    HOME: home,
    USERPROFILE: home,
    APPDATA: home,
    LOCALAPPDATA: home,
    TEMP: temp,
    TMP: temp,
    TMPDIR: temp,
    GIT_ALLOW_PROTOCOL: "file",
    GIT_TERMINAL_PROMPT: "0",
    NODE_OPTIONS: `--import=${pathToFileURL(join(import.meta.dirname, "preload.mjs")).href} --max-old-space-size=2048`,
    WAVE_PACKAGES: packages,
    WAVE_DEADLINE: String(deadline),
  };
};

export type Ran = {
  readonly result: "passed" | "failed" | "stopped";
  /** The names of the tests that passed, without those skipped. */
  readonly passed: readonly string[];
  /** The test files that failed, as far as the run named them. */
  readonly failed: readonly string[];
  /** The CPU time its Node processes used: unlike the clock, a busy PC hardly changes it. */
  readonly cpuSeconds: number;
  /** What the first failed test said. */
  readonly said: string;
  /** What each process executed, when asked for, as coverage.ts reads it. */
  readonly trace: string;
};

export type Copies = {
  readonly dirs: readonly string[];
  /**
   * Runs [tests], paths from the copy's root, with node:test in [cwd]. It stops at the first
   * failure unless `toTheEnd`. An endless loop is a failure too: it runs out of the CPU time these
   * tests may use. `stopped` means that `timeout` ms passed first.
   */
  readonly run: (
    copy: string,
    cwd: string,
    tests: readonly string[],
    limits: {
      readonly timeout: number;
      /** For a test known to need more CPU time than the usual limit. */
      readonly cpuSeconds?: number;
      readonly toTheEnd?: boolean;
      readonly trace?: boolean;
    },
  ) => Promise<Ran>;
  /** Puts [copy] back as the commit has it, or says false: it can't be used any more. */
  readonly restore: (copy: string) => Promise<boolean>;
  /** Deletes the copies. What couldn't be deleted doesn't fail the round: it says what is left. */
  readonly remove: () => Promise<string | null>;
};

/** Makes [count] copies of [commit]. Nothing in them outlives [deadline]. */
export const makeCopies = async (
  root: string,
  commit: string,
  count: number,
  deadline: number,
): Promise<Copies> => {
  await removeLeftovers();
  // Its real name, not a short one like ADMINI~1: preload.mjs compares paths.
  const dir = mkdtempSync(join(realpathSync.native(tmpdir()), `${PREFIX}${process.pid}-`));
  const removeAll = async (): Promise<string | null> => {
    try {
      // Side by side: on Windows deleting thousands of files is the slowest part. One that fails
      // doesn't stop the others.
      await Promise.allSettled(readdirSync(dir).map((name) => remove(join(dir, name))));
      await remove(dir);
      return null;
    } catch (error) {
      return `Left behind, for the next round to delete: ${dir} (${(error as Error).message})`;
    }
  };
  try {
    const env = environment(dir, root, deadline);
    const git = promisify(execFile);
    let runs = 0;
    const dirs = await Promise.all(
      Array.from({ length: count }, async (_, index) => {
        const copy = join(dir, String(index));
        const options = { env: GIT_ENVIRONMENT };
        await git("git", [...CLONE, root, copy], { ...options, windowsHide: true });
        await git("git", ["-C", copy, "remote", "remove", "origin"], {
          ...options,
          windowsHide: true,
        });
        await git("git", ["-C", copy, "checkout", "-q", "--detach", commit], {
          ...options,
          windowsHide: true,
        });
        return copy;
      }),
    );
    return {
      dirs,
      remove: removeAll,
      restore: async (copy) => {
        // Named outright, or git would look for a repository above a copy that lost its own. A test
        // may also have left a hook, or a lock when it was stopped.
        const inCopy = (...args: string[]) =>
          git(
            "git",
            [
              "-c",
              `core.hooksPath=${join(dir, "no-hooks")}`,
              `--git-dir=${join(copy, ".git")}`,
              `--work-tree=${copy}`,
              ...args,
            ],
            { cwd: copy, env, windowsHide: true },
          );
        for (let attempt = 1; attempt <= 3; attempt += 1)
          try {
            await rm(join(copy, ".git", "index.lock"), { force: true });
            await inCopy("checkout", "-qf", "--detach", commit);
            // Ignored files stay, a linked node_modules among them.
            await inCopy("clean", "-fdq");
            return true;
          } catch {
            // A process that was just stopped may still hold a file.
            await wait(attempt * 500);
          }
        return false;
      },
      run: (copy, cwd, tests, { timeout, cpuSeconds = 0, toTheEnd = false, trace = false }) =>
        new Promise((done) => {
          runs += 1;
          const cpuFile = join(dir, `cpu-${runs}`);
          const traceFile = join(dir, `trace-${runs}`);
          const child = spawn(
            process.execPath,
            [
              "--test",
              "--test-isolation=none",
              "--test-reporter=tap",
              // Relative: hundreds of whole paths wouldn't fit a Windows command line.
              ...tests.map((test) => posix.relative(cwd, test)),
            ],
            {
              cwd: join(copy, cwd),
              env: {
                ...env,
                // Where require() looks after the copy's own folders; preload.mjs does the same
                // for import.
                NODE_PATH: [join(root, cwd), root]
                  .map((folder) => join(folder, "node_modules"))
                  .join(delimiter),
                WAVE_COPY: copy,
                WAVE_CPU_SECONDS: String(Math.max(cpuSeconds, 20 + tests.length / 4)),
                WAVE_CPU_FILE: cpuFile,
                ...(trace && { WAVE_TRACE_FILE: traceFile }),
              },
              stdio: ["ignore", "pipe", "ignore"],
              windowsHide: true,
              detached: process.platform !== "win32",
            },
          );
          let stopped: "failed" | "stopped" | null = null;
          const stop = (why: "failed" | "stopped"): void => {
            if (stopped !== null || child.pid === undefined) return;
            stopped = why;
            // With what it started: a test may run programs of its own.
            if (process.platform === "win32")
              execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
            else
              try {
                process.kill(-child.pid, "SIGKILL");
              } catch {
                // It ended by itself just before.
              }
          };
          const timer = setTimeout(() => stop("stopped"), timeout);
          const failed = new Set<string>();
          let failing = false;
          const said: string[] = [];
          const passed: string[] = [];
          let rest = "";
          child.stdout.setEncoding("utf8");
          child.stdout.on("data", (chunk: string) => {
            const lines = (rest + chunk).split("\n");
            rest = lines.pop() ?? "";
            for (const line of lines) {
              if (/^\s*(?:not )?ok /.test(line))
                failing = /^\s*not ok /.test(line) && !/# (?:TODO|SKIP)\b/.test(line);
              const ok = /^\s*ok \d+ - (.*)$/.exec(line)?.[1];
              if (ok !== undefined && !/# (?:TODO|SKIP)\b/.test(ok)) passed.push(ok);
              const at = failing ? /^\s*location: '(.+?):\d+:\d+'/.exec(line)?.[1] : undefined;
              if (failing && said.length < MAX_SAID) said.push(line.trimEnd());
              if (at !== undefined) failed.add(at.replaceAll("\\\\", "/").replaceAll("\\", "/"));
              if (failing && !toTheEnd) stop("failed");
            }
          });
          child.on("close", (code) => {
            clearTimeout(timer);
            const written = (file: string): string => {
              try {
                const text = readFileSync(file, "utf8");
                rmSync(file);
                return text;
              } catch {
                // Every process was stopped before it could write its own.
                return "";
              }
            };
            done({
              trace: trace ? written(traceFile) : "",
              cpuSeconds: written(cpuFile)
                .split("\n")
                .reduce((sum, each) => sum + Number(each), 0),
              said: said.join("\n"),
              passed,
              result: stopped ?? (code === 0 ? "passed" : "failed"),
              failed: tests.filter((test) => [...failed].some((at) => at.endsWith(`/${test}`))),
            });
          });
        }),
    };
  } catch (error) {
    const left = await removeAll();
    throw left === null ? error : new Error(`${(error as Error).message}. ${left}`);
  }
};
