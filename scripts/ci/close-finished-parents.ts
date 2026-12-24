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

/**
 * The issues of [open] to close, each before its own parent, checking the ones whose ids are in
 * [start] and those above them.
 */
export function finishedParents(
  open: OpenIssue[],
  start: string[] = open.map(({ id }) => id),
): OpenIssue[] {
  const issues = new Map(open.map((issue) => [issue.id, issue]));
  const left = new Map(
    open.map(({ id, subIssuesSummary: { total, completed } }) => [id, total - completed]),
  );
  const finished = new Set<OpenIssue>();
  for (const id of start) {
    let issue = issues.get(id);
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

/** The id of [issue]'s parent, or nothing when it has none. */
const parentOf = (repository: string, issue: string): string[] =>
  query(repository, "", `issue(number: ${issue}) { parent { id } }`, [
    "--jq",
    ".data.repository.issue.parent.id // empty",
  ])
    .split("\n")
    .filter(Boolean);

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
  const start = target === "sweep" ? undefined : parentOf(repository, target);
  const finished = start?.length === 0 ? [] : finishedParents(listOpen(repository), start);
  for (const { number } of finished) {
    if (option === "--dry-run") {
      console.log(`Would close #${number}`);
      continue;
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
  }
  if (finished.length === 0) console.log("No finished parent to close.");
}
