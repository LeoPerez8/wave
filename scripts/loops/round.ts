/**
 * A loop's round (docs/agents/loops.md): measures, decides and keeps the result.
 *   node scripts/loops/round.ts <loop>            what this round does, as JSON
 *   git diff --name-only --no-renames origin/main...HEAD | node scripts/loops/round.ts <loop> --merge
 *                                                 who merges a PR that changes these paths
 *   node scripts/loops/round.ts <loop> --resume   the owner resumes a paused loop
 * A loop is a folder here with a definition.json and a measure.ts that prints its report. Its
 * history stays in ~/.wave/loops/<loop>, and a file ~/.wave/loops/STOP stops every loop.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { decideRound, whoMerges } from "./decide.ts";
import {
  attemptsFromComments,
  parseAttempt,
  parseDefinition,
  type Attempt,
  type Definition,
  type HistoryLine,
} from "./format.ts";

const [loop, option, ...rest] = process.argv.slice(2);
if (
  loop === undefined ||
  rest.length > 0 ||
  (option !== undefined && option !== "--merge" && option !== "--resume")
) {
  console.error("usage: node scripts/loops/round.ts <loop> [--merge | --resume]");
  process.exit(64);
}

const folder = resolve(import.meta.dirname, loop);
const home = process.env["WAVE_LOOPS_DIR"] ?? join(homedir(), ".wave", "loops");
const MAX_OUTPUT = 64 * 1024 * 1024;

const readLines = (file: string): unknown[] =>
  existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map((line) => JSON.parse(line) as unknown)
    : [];

const readAttempts = ({ name, trackingIssue }: Definition): Attempt[] => {
  if (trackingIssue === null)
    return readLines(join(home, name, "attempts.jsonl")).map(parseAttempt);
  const pages = execFileSync(
    "gh",
    [
      "api",
      "--paginate",
      "--slurp",
      `repos/LeoPerez8/wave/issues/${trackingIssue}/comments?per_page=100`,
    ],
    { encoding: "utf8", windowsHide: true, maxBuffer: MAX_OUTPUT },
  );
  return attemptsFromComments(
    (JSON.parse(pages) as Parameters<typeof attemptsFromComments>[0][]).flat(),
  );
};

/** What the loop's measure.ts prints, or a failed report that says why it printed none. */
const measure = ({ limits }: Definition): unknown => {
  const { status, stdout, stderr, error } = spawnSync(
    process.execPath,
    [join(folder, "measure.ts")],
    {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: MAX_OUTPUT,
      timeout: limits.hours * 3_600_000,
    },
  );
  if (error !== undefined || status !== 0)
    return { failed: `measure.ts failed: ${error?.message ?? stderr.trim().slice(-1000)}` };
  try {
    return JSON.parse(stdout) as unknown;
  } catch {
    return { failed: "measure.ts didn't print a JSON report" };
  }
};

const run = (): void => {
  const definition = parseDefinition(
    JSON.parse(readFileSync(join(folder, "definition.json"), "utf8")),
  );
  const stopped = existsSync(join(home, "STOP"));
  if (option === "--merge") {
    const paths = readFileSync(0, "utf8")
      .split(/\r?\n/)
      .filter((path) => path !== "");
    const attempts = stopped ? [] : readAttempts(definition);
    console.log(JSON.stringify(whoMerges({ definition, attempts, paths, stopped }), null, 2));
    return;
  }
  const kept = join(home, definition.name);
  const historyFile = join(kept, "history.jsonl");
  const keep = (line: HistoryLine): void => {
    mkdirSync(kept, { recursive: true });
    appendFileSync(historyFile, `${JSON.stringify(line)}\n`);
  };
  if (option === "--resume") {
    keep({ at: new Date().toISOString(), resumed: true });
    return;
  }
  const attempts = stopped ? [] : readAttempts(definition);
  const report = stopped ? { failed: "The stop switch is on" } : measure(definition);
  const history = readLines(historyFile) as HistoryLine[];
  const now = new Date().toISOString();
  const round = decideRound({ definition, report, history, attempts, stopped, now });
  keep(round);
  console.log(JSON.stringify(round, null, 2));
};

try {
  run();
} catch (error) {
  console.error(`${loop}: ${(error as Error).message}`);
  process.exit(1);
}
