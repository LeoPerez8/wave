// Opens an issue for a failed weekly promotion, or comments on the one its version already has.
//   node scripts/ci/weekly-failure.ts
// Two jobs run it, each for its own run: promote.yml's when the scheduled promotion fails, and
// ci.yml's when the run it started on the stable tag does. The second starts only when the first
// succeeded, so one failure is reported once. The repo is public, so the text holds only the
// version, job names and links, and never a line of a log.
// Env: GH_TOKEN (issues: write, actions: read), VERSION (its -ti or stable tag, or empty when the
// promotion failed before it picked one) and the run's GITHUB_* names.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const WORKFLOW_BOT = "github-actions[bot]";

type Job = { name: string; conclusion: string | null; html_url: string };
export type Issue = { number: number; title: string; state: string; user: string };

/** What to write, and the issue to write it on when the version has one. */
export const weeklyFailure = (input: {
  version: string;
  runUrl: string;
  jobs: readonly Job[];
  issues: readonly Issue[];
}): { title: string; body: string; issue?: Issue } => {
  const version = /^(v\d+\.\d+\.\d+)(?:-ti)?$/.exec(input.version)?.[1];
  const title = version
    ? `Weekly promotion of ${version} failed`
    : "Weekly promotion failed before it picked a version";
  // A job that hasn't finished is the one writing this.
  const failed = input.jobs.filter(
    ({ conclusion }) => conclusion && !["success", "skipped", "neutral"].includes(conclusion),
  );
  const body = [
    `The weekly promotion${version ? ` of ${version}` : ""} to \`main\` failed.`,
    "",
    ...failed.map(({ name, html_url }) => `- Failed job: [${name}](${html_url})`),
    `- Run: ${input.runUrl}`,
    "",
    "How to go on: `docs/release-provenance.md`, Weekly promotion.",
  ].join("\n");
  // The repo is public, so anyone can open an issue with this title.
  const issue = input.issues.find((each) => each.title === title && each.user === WORKFLOW_BOT);
  return issue ? { title, body, issue } : { title, body };
};

const gh = (...args: string[]) =>
  execFileSync("gh", args, { encoding: "utf8", timeout: 60_000, windowsHide: true });

const listOf = <T>(path: string, fields: string): T[] =>
  gh("api", path, "--paginate", "--jq", `${fields} | @json`)
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { env } = process;
  const repo = `repos/${env.GITHUB_REPOSITORY}`;
  const run = env.GITHUB_RUN_ID;
  const { title, body, issue } = weeklyFailure({
    version: env.VERSION ?? "",
    runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${run}`,
    jobs: listOf<Job>(
      `${repo}/actions/runs/${run}/attempts/${env.GITHUB_RUN_ATTEMPT}/jobs?per_page=100`,
      ".jobs[] | {name, conclusion, html_url}",
    ),
    issues: listOf<Issue>(
      `${repo}/issues?state=all&creator=${encodeURIComponent(WORKFLOW_BOT)}&per_page=100`,
      ".[] | select(.pull_request | not) | {number, title, state, user: .user.login}",
    ),
  });
  if (issue) {
    if (issue.state === "closed")
      gh("api", "-X", "PATCH", `${repo}/issues/${issue.number}`, "-f", "state=open");
    gh("api", `${repo}/issues/${issue.number}/comments`, "-f", `body=${body}`);
    console.log(`Commented on #${issue.number}.`);
  } else {
    const number = gh(
      "api",
      `${repo}/issues`,
      "-f",
      `title=${title}`,
      "-f",
      `body=${body}`,
      "-f",
      "labels[]=bug",
      "--jq",
      ".number",
    );
    console.log(`Opened #${number.trim()}.`);
  }
}
