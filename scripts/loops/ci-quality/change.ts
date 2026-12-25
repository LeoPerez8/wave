// What a branch changes since its base, and whether it only adds tests. check.ts and prove.ts are
// the commands that use it.
import { execFileSync } from "node:child_process";
import { readAdditions } from "./additions.ts";
import { GIT_ENVIRONMENT } from "./copies.ts";
import { readSuites, type Suite } from "./repo.ts";

/** One test file of the change: its suite, and its source before it, or null for a new file. */
export type Added = {
  readonly file: string;
  readonly suite: Suite;
  readonly before: string | null;
};

export const gitIn =
  (root: string) =>
  (...args: string[]): string =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 256 * 1024 * 1024,
      env: GIT_ENVIRONMENT,
    });

/** What the commits of [root] change since they left [base]. */
export const readChange = (
  root: string,
  base: string,
): { readonly added: readonly Added[]; readonly refused: readonly string[] } => {
  const git = gitIn(root);
  const refused: string[] = [];
  if (git("status", "--porcelain", "--untracked-files=no").trim() !== "")
    refused.push("The checkout has changes that aren't committed, and only commits are read");
  const from = git("merge-base", base, "HEAD").trim();
  const suites = readSuites(root);
  let tests = 0;
  // ":100644 100644 <blob> <blob> M", then the path.
  const parts = git("diff", "--raw", "-z", "--no-renames", from, "HEAD").split("\0");
  const added: Added[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [, mode, , , status] = (parts[i] ?? "").split(" ");
    const file = parts[i + 1] ?? "";
    const suite = suites.find((one) => one.tests.has(file));
    if (status === "D") refused.push(`${file}: deleted`);
    else if (file.startsWith("scripts/loops/")) refused.push(`${file}: a loop's own file`);
    else if (suite === undefined || !/\.test\.[cm]?[jt]s$/.test(file))
      refused.push(`${file}: not a test file that runs in Node`);
    else if (mode !== "100644") refused.push(`${file}: not an ordinary file`);
    else {
      const before = status === "A" ? null : git("show", `${from}:${file}`);
      const additions = readAdditions(before, git("show", `HEAD:${file}`));
      refused.push(...additions.refused.map((why) => `${file}: ${why}`));
      tests += additions.tests;
      added.push({ file, suite, before });
    }
  }
  if (tests === 0) refused.push("No test was added");
  return { added, refused };
};
