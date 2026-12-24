// Lists origin's branches with what each would get, and deletes the ones merged into main. Run
// it by hand for what GitHub's delete-on-merge misses: a ticket branch has no PR of its own.
//   node scripts/ci/merged-branches.ts > <list>           dry run: name, SHA, keep|remove, reason
//   node scripts/ci/merged-branches.ts --delete <list>    delete what a reviewed list removes
// --delete checks every branch again and skips one that has moved or is now kept. The list is
// the way back: git push origin <sha>:refs/heads/<name>.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type Branch = { name: string; sha: string };
export type Row = Branch & { action: "keep" | "remove"; reason: string };

type GithubUse = "openPrs" | "openIssues" | "issueWords";
/** What keeps a branch that main already has. */
export type Uses = {
  /** The heads and bases of open PRs. */
  openPrs: Set<string>;
  /** The numbers of open issues. */
  openIssues: Set<number>;
  /** The words in open issues: a spec names its canvas branch. */
  issueWords: Set<string>;
  /** The branches a worktree has checked out, or a lane was taken for. */
  checkedOut: Set<string>;
  /** The words in the workflows and scripts, a branch's name among them when one uses it. */
  words: Set<string>;
  /** What comes before the `*` of each pattern in the workflows. */
  prefixes: string[];
};

/** Each branch with its action and reason; [inMain] has every commit of main. */
export function planBranches(branches: Branch[], inMain: Set<string>, uses: Uses): Row[] {
  const keepReason = ({ name, sha }: Branch) => {
    if (name === "main") return "main";
    if (!inMain.has(sha)) return "not merged into main";
    if (uses.openPrs.has(name)) return "open PR";
    if (uses.checkedOut.has(name)) return "checked out in a worktree or lane";
    if (uses.words.has(name) || uses.prefixes.some((prefix) => name.startsWith(prefix)))
      return "named by a workflow or script";
    // An open spec's integration branch, or a ticket that isn't finished.
    const issues = [...name.matchAll(/(?<=^|\/)\d+(?=-|$)/g)].map(([number]) => Number(number));
    if (issues.some((issue) => uses.openIssues.has(issue))) return "its issue is open";
    return uses.issueWords.has(name) ? "named by an open issue" : undefined;
  };
  return branches.map((branch) => {
    const reason = keepReason(branch);
    return reason
      ? { ...branch, action: "keep", reason }
      : { ...branch, action: "remove", reason: "merged into main" };
  });
}

const run = (cwd: string, command: string, args: string[]) =>
  execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 2 ** 28,
    windowsHide: true,
  });
const lines = (text: string) => text.split(/\r?\n/).filter(Boolean);
/** The words of [text] that could be a branch or a pattern of them, as the branch is named. */
const wordsOf = (text: string) =>
  text
    .split(/[^\w./*-]+/)
    .map((word) => word.replace(/^\/\/github\.com\/[^/]+\/[^/]+\/tree\//, ""))
    .map((word) => word.replace(/^(?:refs\/heads|refs\/remotes\/origin|origin)\//, ""))
    .map((word) => word.replace(/\.+$/, ""));

/** Origin's branches as they are now. */
export const remoteBranches = (cwd: string): Branch[] =>
  lines(run(cwd, "git", ["ls-remote", "--heads", "origin"])).map((line) => {
    const [sha = "", ref = ""] = line.split("\t");
    return { sha, name: ref.replace("refs/heads/", "") };
  });

/** Every commit of origin's newest main. */
export const mainCommits = (cwd: string): Set<string> => {
  run(cwd, "git", ["fetch", "-q", "origin", "+refs/heads/main:refs/remotes/origin/main"]);
  return new Set(lines(run(cwd, "git", ["rev-list", "origin/main"])));
};

/** The uses git knows: worktrees, lanes, and main's workflows and scripts. */
export const localUses = (cwd: string): Omit<Uses, GithubUse> => {
  const checkedOut = new Set(
    lines(run(cwd, "git", ["worktree", "list", "--porcelain"]))
      .filter((line) => line.startsWith("branch "))
      .map((line) => line.replace("branch refs/heads/", "")),
  );
  // lane.sh records the branch a lane was taken for on this file's second line.
  const common = run(cwd, "git", ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const worktrees = join(common.trim(), "worktrees");
  for (const worktree of existsSync(worktrees) ? readdirSync(worktrees) : []) {
    const holder = join(worktrees, worktree, "wave-lane-holder");
    const taken = existsSync(holder) && lines(readFileSync(holder, "utf8"))[1];
    if (taken) checkedOut.add(taken);
  }
  const wordsIn = (...paths: string[]) => {
    const files = lines(run(cwd, "git", ["ls-tree", "-r", "--name-only", "origin/main", ...paths]));
    if (files.length === 0) return [];
    return wordsOf(run(cwd, "git", ["grep", "-hI", "-e", "", "origin/main", "--", ...paths]));
  };
  return {
    checkedOut,
    words: new Set(wordsIn(".github", "scripts")),
    prefixes: wordsIn(".github/workflows")
      .filter((word) => word.indexOf("*") > 0)
      .map((word) => word.slice(0, word.indexOf("*"))),
  };
};

/** The uses only GitHub knows. A failed read throws, so nothing is planned without them. */
const githubUses = (cwd: string): Pick<Uses, GithubUse> => {
  const open = (kind: string, fields: string) =>
    lines(
      run(cwd, "gh", [
        "api",
        "--paginate",
        `repos/{owner}/{repo}/${kind}?state=open&per_page=100`,
        "--jq",
        fields,
      ]),
    );
  return {
    openPrs: new Set(open("pulls", ".[] | .head.ref, .base.ref")),
    openIssues: new Set(open("issues", ".[].number").map(Number)),
    issueWords: new Set(open("issues", '.[].body // ""').flatMap(wordsOf)),
  };
};

/**
 * Deletes [branches] from origin, many per push, each only while it is still at its SHA. Gives
 * back the names deleted; git's output says why any other wasn't.
 */
export function deleteBranches(cwd: string, branches: Branch[], perPush = 100): string[] {
  const deleted: string[] = [];
  for (let start = 0; start < branches.length; start += perPush) {
    const batch = branches.slice(start, start + perPush);
    const { stdout, stderr, error } = spawnSync(
      "git",
      [
        "push",
        "--porcelain",
        ...batch.map(({ name, sha }) => `--force-with-lease=refs/heads/${name}:${sha}`),
        "origin",
        ...batch.map(({ name }) => `:refs/heads/${name}`),
      ],
      { cwd, encoding: "utf8", windowsHide: true },
    );
    if (error) throw error;
    const gone = lines(stdout).flatMap((line) => /^-\t:refs\/heads\/(\S+)\t/.exec(line)?.[1] ?? []);
    deleted.push(...gone);
    if (gone.length < batch.length) console.error(stdout + stderr);
  }
  return deleted;
}

export const formatRow = ({ name, sha, action, reason }: Row) =>
  [name, sha, action, reason].join("\t");

/** The rows of [current] that a reviewed [list] removes too, at the same SHA. */
export function reviewed(list: string, current: Row[]): Row[] {
  const rows = new Set(lines(list));
  return current.filter((row) => row.action === "remove" && rows.has(formatRow(row)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [option, file, ...rest] = process.argv.slice(2);
  if (rest.length > 0 || (option !== undefined && (option !== "--delete" || !file))) {
    console.error("usage: merged-branches.ts [--delete <list>]");
    process.exit(2);
  }
  const cwd = process.cwd();
  const list = file && readFileSync(file, "utf8");
  // Main first: a branch that merges in between stays for the next run.
  const inMain = mainCommits(cwd);
  const uses = { ...localUses(cwd), ...githubUses(cwd) };
  const rows = planBranches(remoteBranches(cwd), inMain, uses);
  if (list === undefined) {
    for (const row of rows) console.log(formatRow(row));
    const counts = Map.groupBy(rows, ({ action, reason }) => `${action}: ${reason}`);
    for (const [reason, { length }] of counts) console.error(`${length} ${reason}`);
  } else {
    const listed = lines(list).filter((line) => line.split("\t")[2] === "remove").length;
    const deleted = deleteBranches(cwd, reviewed(list, rows));
    console.log(`Deleted ${deleted.length} of the ${listed} branches the list removes.`);
  }
}
