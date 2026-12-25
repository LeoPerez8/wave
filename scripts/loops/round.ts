/**
 * A loop's round (docs/agents/loops.md): measures, decides and keeps the result.
 *   node scripts/loops/round.ts <loop>            what this round does, as JSON
 *   git diff --name-only --no-renames origin/main...HEAD | node scripts/loops/round.ts <loop> --merge
 *                                                 who merges a PR that changes these paths
 *   node scripts/loops/round.ts <loop> --resume   the owner resumes a paused loop
 * A loop is a folder here with a definition.json and a measure.ts that prints its report. Its
 * history stays in ~/.wave/loops/<loop>, and a file STOP or STOP.txt in ~/.wave/loops stops every
 * loop.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { decideRound, whoMerges } from "./decide.ts";
import { parseDefinition, type Definition, type HistoryLine } from "./format.ts";
import { historyFileOf, home, readAttempts, readHistory, stopSwitchOn } from "./records.ts";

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
const MAX_OUTPUT = 64 * 1024 * 1024;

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
  const stopped = stopSwitchOn();
  const keep = (line: HistoryLine): void => {
    mkdirSync(join(home, definition.name), { recursive: true });
    // The break comes first, so a line cut short by a crash can't damage this one.
    appendFileSync(historyFileOf(definition.name), `\n${JSON.stringify(line)}`);
  };
  if (option === "--resume") {
    keep({ at: new Date().toISOString(), resumed: true });
    return;
  }
  const { attempts, merged } = stopped
    ? { attempts: { read: [], damaged: [] }, merged: new Set<number>() }
    : readAttempts(definition);
  if (option === "--merge") {
    const paths = readFileSync(0, "utf8")
      .split(/\r?\n/)
      .filter((path) => path !== "");
    const answer = whoMerges({ definition, attempts, merged, paths, stopped });
    console.log(JSON.stringify(answer, null, 2));
    return;
  }
  const report = stopped ? { failed: "The stop switch is on" } : measure(definition);
  const history = readHistory(definition.name);
  const now = new Date().toISOString();
  const round = decideRound({ definition, report, history, attempts, merged, stopped, now });
  keep(round);
  console.log(JSON.stringify(round, null, 2));
};

try {
  run();
} catch (error) {
  console.error(`${loop}: ${(error as Error).message}`);
  process.exit(1);
}
