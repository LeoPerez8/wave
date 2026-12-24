// Disposable copies of a commit, the only place a bug is ever written. They live in the system's
// temporary folder, outside every worktree, and a later round removes what a crash left.
import { execFile, execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, posix } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const PREFIX = "wave-ci-quality-";
/** Longer than any round, so a folder this old is left over even if its process id is in use. */
const ABANDONED = 3 * 3_600_000;

// The same line ends on every machine, or a bug's place in its file would depend on it.
const CLONE = ["clone", "-q", "--shared", "--no-checkout", "-c", "core.autocrlf=false"];

/** What the tests of Core and the scripts read. The rest would only make the copy slow. */
const NEEDED = [
  "/*",
  "!/apps/",
  "/apps/*/*.*",
  "!/packages/kotlin-shared/",
  "!/packages/client/",
  "!/docs/performance/",
];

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
  const git = execFileSync("git", ["--exec-path"], { encoding: "utf8", windowsHide: true }).trim();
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

export type Copies = {
  readonly dirs: readonly string[];
  /**
   * Runs [tests], paths from the copy's root, with node:test in [cwd]. It stops at the first
   * failure unless [toTheEnd]. An endless loop is a failure too: it runs out of the CPU time these
   * tests may use. `stopped` means that [timeout] ms passed first.
   */
  readonly run: (
    copy: string,
    cwd: string,
    tests: readonly string[],
    timeout: number,
    toTheEnd?: boolean,
  ) => Promise<{ readonly result: "passed" | "failed" | "stopped"; readonly failed: string[] }>;
  readonly remove: () => Promise<void>;
};

/** Makes [count] copies of [commit]. Nothing in them outlives [deadline]. */
export const makeCopies = async (
  root: string,
  commit: string,
  count: number,
  deadline: number,
): Promise<Copies> => {
  await removeLeftovers();
  const dir = mkdtempSync(join(tmpdir(), `${PREFIX}${process.pid}-`));
  const removeAll = async (): Promise<void> => {
    // Side by side: on Windows deleting thousands of files is the slowest part.
    await Promise.all(readdirSync(dir).map((name) => remove(join(dir, name))));
    await remove(dir);
  };
  try {
    const env = environment(dir, root, deadline);
    const git = promisify(execFile);
    const dirs = await Promise.all(
      Array.from({ length: count }, async (_, index) => {
        const copy = join(dir, String(index));
        const quiet = { windowsHide: true };
        await git("git", [...CLONE, root, copy], quiet);
        await git("git", ["-C", copy, "remote", "remove", "origin"], quiet);
        await git("git", ["-C", copy, "sparse-checkout", "set", "--no-cone", ...NEEDED], quiet);
        await git("git", ["-C", copy, "checkout", "-q", "--detach", commit], quiet);
        return copy;
      }),
    );
    return {
      dirs,
      remove: removeAll,
      run: (copy, cwd, tests, timeout, toTheEnd = false) =>
        new Promise((done) => {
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
              env: { ...env, WAVE_COPY: copy, WAVE_CPU_SECONDS: String(20 + tests.length / 4) },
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
            else process.kill(-child.pid, "SIGKILL");
          };
          const timer = setTimeout(() => stop("stopped"), timeout);
          const failed = new Set<string>();
          let failing = false;
          let rest = "";
          child.stdout.setEncoding("utf8");
          child.stdout.on("data", (chunk: string) => {
            const lines = (rest + chunk).split("\n");
            rest = lines.pop() ?? "";
            for (const line of lines) {
              if (/^\s*(?:not )?ok /.test(line))
                failing = /^\s*not ok /.test(line) && !/# (?:TODO|SKIP)\b/.test(line);
              const at = failing ? /^\s*location: '(.+?):\d+:\d+'/.exec(line)?.[1] : undefined;
              if (at !== undefined) failed.add(at.replaceAll("\\\\", "/").replaceAll("\\", "/"));
              if (failing && !toTheEnd) stop("failed");
            }
          });
          child.on("close", (code) => {
            clearTimeout(timer);
            done({
              result: stopped ?? (code === 0 ? "passed" : "failed"),
              failed: tests.filter((test) => [...failed].some((at) => at.endsWith(`/${test}`))),
            });
          });
        }),
    };
  } catch (error) {
    await removeAll();
    throw error;
  }
};
