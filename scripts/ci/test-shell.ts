import { existsSync } from "node:fs";
import { win32 } from "node:path";

/** Resolve the POSIX shell used by repository fixtures, independent of PATH's bash ordering. */
export const fixtureShellPath = (
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  exists: (path: string) => boolean = existsSync,
): string => {
  if (platform !== "win32") return "bash";

  const candidates = [
    env.ProgramW6432 && win32.join(env.ProgramW6432, "Git", "bin", "bash.exe"),
    env.ProgramFiles && win32.join(env.ProgramFiles, "Git", "bin", "bash.exe"),
    env["ProgramFiles(x86)"] && win32.join(env["ProgramFiles(x86)"], "Git", "bin", "bash.exe"),
    ...(env.PATH ?? "").split(";").flatMap((entry) => {
      const paths: string[] = [];
      let ancestor = win32.resolve(entry);
      for (let depth = 0; depth < 5; depth += 1) {
        paths.push(
          win32.join(ancestor, "bin", "bash.exe"),
          win32.join(ancestor, "usr", "bin", "bash.exe"),
        );
        const parent = win32.dirname(ancestor);
        if (parent === ancestor) break;
        ancestor = parent;
      }
      return paths;
    }),
  ].filter((path): path is string => Boolean(path));

  const gitBash = candidates.find(
    (path) => /\\Git\\(?:bin|usr\\bin)\\bash\.exe$/i.test(path) && exists(path),
  );
  if (gitBash !== undefined) return gitBash;
  throw new Error(
    "Git Bash was not found. Install Git for Windows with Git Bash, then run the affected tests again.",
  );
};

export const fixtureShell = (env: NodeJS.ProcessEnv = process.env): string =>
  fixtureShellPath(process.platform, env);

// Git for Windows' launcher prepends its own Git even when a fixture supplies a stub.
// Put the fixture first inside Bash, after startup and drive-letter conversion.
export const fixtureArguments = (bin: string, ...args: string[]) => [
  "-c",
  'set -e; stub=$(cd "$1" && pwd); shift; export PATH="$stub:$PATH"; exec "$BASH" "$@"',
  "fixture",
  bin,
  ...args,
];
