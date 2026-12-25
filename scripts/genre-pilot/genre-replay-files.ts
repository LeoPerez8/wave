/** The genre replay's private files, in `genre-replay` inside the pilot directory. See README.md. */
import { createReadStream, existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pilotDir } from "./io.ts";
import type { Reference } from "./genre-accuracy.ts";
import type { RecordedAnswer, SampleSong } from "./genre-replay.ts";

export const SAMPLE = "sample.json";
export const REFERENCE = "reference.json";
export const REPORT = "report.json";
export const MISSING = "missing-requests.json";
/** The answers `import-genre-replay.ts` writes. A recording run writes an `answers*.jsonl` of its own. */
export const IMPORTED = "answers-imported.jsonl";

export const replayDir = (): string => join(pilotDir(), "genre-replay");

/**
 * Runs a command that must print nothing private: a failure names its kind alone, since an error's
 * message can quote a path or a row.
 */
export const runPrivately = async (command: () => Promise<void>): Promise<void> => {
  try {
    await command();
  } catch (cause) {
    process.stderr.write(
      cause instanceof ReplayInputError
        ? `${cause.message}\n`
        : `The run failed (${cause instanceof Error ? cause.name : "unknown error"}).\n`,
    );
    process.exitCode = 1;
  }
};

/** A problem with the private input, worded without a path or a row. */
export class ReplayInputError extends Error {}

const readJson = (dir: string, name: string): unknown => {
  const path = join(dir, name);
  if (!existsSync(path))
    throw new ReplayInputError(`No ${name} in the genre-replay directory: see README.md.`);
  return JSON.parse(readFileSync(path, "utf8"));
};

export const readSample = (dir: string): SampleSong[] => readJson(dir, SAMPLE) as SampleSong[];

export const readReference = (dir: string): Reference => readJson(dir, REFERENCE) as Reference;

/**
 * Every answer in [dir]'s `answers*.jsonl` files, by request. The files are read in name order,
 * and a later answer to the same request replaces an earlier one.
 */
export const readAnswers = async (dir: string): Promise<Map<string, RecordedAnswer>> => {
  const answers = new Map<string, RecordedAnswer>();
  const files = readdirSync(dir)
    .filter((name) => /^answers.*\.jsonl$/.test(name))
    .sort();
  for (const file of files)
    // Line by line: a whole recording is longer than one string can be.
    for await (const line of createInterface({ input: createReadStream(join(dir, file)) })) {
      if (line.trim() === "") continue;
      const answer = JSON.parse(line) as RecordedAnswer;
      answers.set(answer.request, answer);
    }
  return answers;
};
