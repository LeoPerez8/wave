// Closes an open issue once all its sub-issues are closed, then checks its own parent in the same
// run: an issue closed with the workflow's token starts no new one. GitHub counts a sub-issue
// closed as not planned among the completed ones, so closed is closed either way.
//   node scripts/ci/close-finished-parents.ts <issue> [--dry-run]   check a closed issue's parents
//   node scripts/ci/close-finished-parents.ts sweep [--dry-run]     check every open issue
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** An open issue as GitHub's GraphQL API has it. */
export type OpenIssue = {
  id: string;
  number: number;
  parent: { id: string } | null;
  subIssuesSummary: { total: number; completed: number };
};

/** An issue's parent as it is now. */
export type Parent = Pick<OpenIssue, "number" | "subIssuesSummary"> & { state: "OPEN" | "CLOSED" };

/**
 * Closes each finished parent above [issue], up to the first with an open sub-issue. Each parent
 * is read after the close below it, so of two runs that meet at one, the last to close a sub-issue
 * finds it finished. A closed parent is passed: a run that failed may have left the ones above it.
 */
export function closeFinishedAbove(
  issue: number,
  parentOf: (issue: number) => Parent | undefined,
  close: (issue: number) => void,
): void {
  for (let parent = parentOf(issue); parent; parent = parentOf(parent.number)) {
    if (parent.state === "CLOSED") continue;
    const { total, completed } = parent.subIssuesSummary;
    if (completed < total) return;
    close(parent.number);
  }
}

/** The issues of [open] to close, each before its own parent. */
export function finishedParents(open: OpenIssue[]): OpenIssue[] {
  const issues = new Map(open.map((issue) => [issue.id, issue]));
  const left = new Map(
    open.map(({ id, subIssuesSummary: { total, completed } }) => [id, total - completed]),
  );
  const finished = new Set<OpenIssue>();
  for (const start of open) {
    let issue: OpenIssue | undefined = start;
    while (
      issue &&
      !finished.has(issue) &&
      issue.subIssuesSummary.total > 0 &&
      left.get(issue.id) === 0
    ) {
      finished.add(issue);
      const parent: OpenIssue | undefined = issue.parent ? issues.get(issue.parent.id) : undefined;
      if (parent) left.set(parent.id, left.get(parent.id)! - 1);
      issue = parent;
    }
  }
  return [...finished];
}

const gh = (args: string[]) =>
  execFileSync("gh", args, { encoding: "utf8", timeout: 60000, windowsHide: true });

const query = (repository: string, variables: string, fields: string, args: string[]) => {
  const [owner, name] = repository.split("/");
  const text = `query($owner: String!, $name: String!${variables}) {
    repository(owner: $owner, name: $name) { ${fields} }
  }`;
  return gh([
    "api",
    "graphql",
    "-f",
    `query=${text}`,
    "-f",
    `owner=${owner}`,
    "-f",
    `name=${name}`,
    ...args,
  ]);
};

const listOpen = (repository: string): OpenIssue[] =>
  query(
    repository,
    ", $endCursor: String",
    `issues(states: OPEN, first: 100, after: $endCursor) {
      nodes { id number parent { id } subIssuesSummary { total completed } }
      pageInfo { hasNextPage endCursor }
    }`,
    ["--paginate", "--jq", ".data.repository.issues.nodes[]"],
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as OpenIssue);

/** [issue]'s parent, unless it has none in this repository. */
const readParent = (repository: string, issue: number): Parent | undefined => {
  const parent = query(
    repository,
    "",
    `nameWithOwner issue(number: ${issue}) {
      parent { number state repository { nameWithOwner } subIssuesSummary { total completed } }
    }`,
    [
      "--jq",
      ".data.repository | .nameWithOwner as $here | .issue.parent // empty | select(.repository.nameWithOwner == $here)",
    ],
  );
  return parent.trim() ? (JSON.parse(parent) as Parent) : undefined;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [target = "", option] = process.argv.slice(2);
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  if (
    !/^(?:sweep|[1-9]\d*)$/.test(target) ||
    (option !== undefined && option !== "--dry-run") ||
    !/^[\w.-]+\/[\w.-]+$/.test(repository)
  ) {
    console.error(
      "usage: GITHUB_REPOSITORY=<owner/repo> close-finished-parents.ts <issue>|sweep [--dry-run]",
    );
    process.exit(2);
  }
  const dryRun = option === "--dry-run";
  const finished: number[] = [];
  const close = (number: number) => {
    finished.push(number);
    if (dryRun) {
      console.log(`Would close #${number}`);
      return;
    }
    gh([
      "issue",
      "close",
      String(number),
      "--repo",
      repository,
      "--reason",
      "completed",
      "--comment",
      "Closed automatically because all its sub-issues are closed.",
    ]);
    console.log(`Closed #${number}`);
  };
  if (target === "sweep") {
    for (const { number } of finishedParents(listOpen(repository))) close(number);
  } else {
    const parentOf = (issue: number) => {
      const parent = readParent(repository, issue);
      // A dry run left [issue] open, so its parent still counts it.
      if (parent && dryRun && finished.includes(issue)) parent.subIssuesSummary.completed += 1;
      return parent;
    };
    closeFinishedAbove(Number(target), parentOf, close);
  }
  if (finished.length === 0) console.log("No finished parent to close.");
}
