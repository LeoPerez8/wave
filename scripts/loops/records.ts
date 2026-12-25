// What the loops keep between rounds: the history on this machine, and the attempts on GitHub.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import {
  attemptsFromComments,
  parseAttempt,
  parseHistoryLine,
  readEach,
  type Attempt,
  type Definition,
  type HistoryLine,
  type Readable,
} from "./format.ts";

/** Where every loop keeps its history, on this machine only. */
export const home = process.env["WAVE_LOOPS_DIR"] ?? join(homedir(), ".wave", "loops");
const MAX_OUTPUT = 64 * 1024 * 1024;

const readLines = <T>(file: string, parse: (value: unknown) => T): Readable<T> =>
  readEach(
    (existsSync(file) ? readFileSync(file, "utf8") : "")
      .split("\n")
      .map((json, index) => ({ where: `${basename(file)} line ${index + 1}`, json }))
      .filter(({ json }) => json.trim() !== ""),
    parse,
  );

/** Every page of a list in this repo's issues. */
const issues = <T>(path: string): T[] => {
  const pages = execFileSync(
    "gh",
    ["api", "--paginate", "--slurp", `repos/LeoPerez8/wave/issues${path}per_page=100`],
    { encoding: "utf8", windowsHide: true, maxBuffer: MAX_OUTPUT },
  );
  return (JSON.parse(pages) as T[][]).flat();
};

type Records = { readonly attempts: Readable<Attempt>; readonly merged: ReadonlySet<number> };

/** The loop's attempts, and the PRs GitHub has as merged with the `loop` label. */
export const readAttempts = ({ name, trackingIssue }: Definition): Records => {
  const local =
    trackingIssue === null
      ? readLines(join(home, name, "attempts.jsonl"), parseAttempt)
      : { read: [], damaged: [] };
  try {
    const attempts =
      trackingIssue === null ? local : attemptsFromComments(issues(`/${trackingIssue}/comments?`));
    const closed = issues<{
      readonly number: number;
      readonly pull_request?: { readonly merged_at: string | null };
    }>("?labels=loop&state=closed&");
    const merged = closed.filter(({ pull_request: pr }) => (pr?.merged_at ?? null) !== null);
    return { attempts, merged: new Set(merged.map(({ number }) => number)) };
  } catch (error) {
    const why = `GitHub couldn't be read: ${(error as Error).message}`;
    return {
      attempts: { read: local.read, damaged: [...local.damaged, why] },
      merged: new Set(),
    };
  }
};

export const historyFileOf = (loop: string): string => join(home, loop, "history.jsonl");

export const readHistory = (loop: string): Readable<HistoryLine> =>
  readLines(historyFileOf(loop), parseHistoryLine);

/** Whether the owner's switch that stops every loop is on. */
export const stopSwitchOn = (): boolean =>
  ["STOP", "STOP.txt"].some((name) => existsSync(join(home, name)));
