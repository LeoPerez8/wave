// What earlier rounds found, kept with the loop's history. A result counts only while the file, the
// tests that reach it and the code that makes and judges bugs are as they were.
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { Bug } from "./bugs.ts";

/** One bug a round tried: the test files that caught it, or null when none did. */
export type Tried = { readonly bug: Bug; readonly by: readonly string[] | null };

/** What was found in one file, as a line of results.jsonl. */
export type Kept = {
  readonly file: string;
  readonly at: string;
  readonly maker: string;
  readonly source: string;
  /** Each test that could reach the file, as [hashOfTest] gives it. */
  readonly tests: readonly string[];
  readonly bugs: readonly Tried[];
};

/** Of a text, whatever its line ends. Short, since one line holds up to hundreds. */
export const hashOf = (...parts: readonly string[]): string =>
  createHash("sha256").update(parts.join("\0").replaceAll("\r\n", "\n")).digest("hex").slice(0, 16);

/** The code that makes and judges bugs, and says which tests reach a file. */
const MAKERS = [
  "bugs.ts",
  "sample.ts",
  "repo.ts",
  "copies.ts",
  "coverage.ts",
  "preload.mjs",
  "judge.ts",
];
export const makerOf = (): string =>
  hashOf(...MAKERS.map((name) => readFileSync(join(import.meta.dirname, name), "utf8")));

/**
 * The kept results of [maker] from [file], the latest for each source file. Leaves in it only the
 * latest of each maker since [oldest]: a round on a branch that judges another way mustn't cost
 * main its results.
 */
export const readKept = (file: string, maker: string, oldest: number): Map<string, Kept> => {
  const latest = new Map<string, Kept>();
  for (const line of existsSync(file) ? readFileSync(file, "utf8").split("\n") : []) {
    try {
      const one = JSON.parse(line) as Kept;
      if (Date.parse(one.at) >= oldest) latest.set(`${one.maker} ${one.file}`, one);
    } catch {
      // A line cut short by a crash: that file is measured again.
    }
  }
  mkdirSync(dirname(file), { recursive: true });
  // Whole or not at all, also when the round is stopped here.
  writeFileSync(
    `${file}.new`,
    [...latest.values()].map((one) => `${JSON.stringify(one)}\n`).join(""),
  );
  renameSync(`${file}.new`, file);
  return new Map(
    [...latest.values()].filter((one) => one.maker === maker).map((one) => [one.file, one]),
  );
};

/** Adds a result as soon as it is known, so a round that is stopped loses nothing. */
export const keep = (file: string, one: Kept): void =>
  appendFileSync(file, `\n${JSON.stringify(one)}\n`);

/**
 * What [kept] still says once a file's tests are [now], by path and hash: the bugs that stay caught
 * or missed, and the tests a missed bug hasn't met. A bug whose test changed is tried again.
 */
export const stillKnown = (
  kept: Kept,
  now: ReadonlyMap<string, string>,
): { readonly known: Tried[]; readonly again: Bug[]; readonly unmet: string[] } => {
  const met = new Set(kept.tests);
  const unmet = [...now].filter(([, hash]) => !met.has(hash)).map(([test]) => test);
  const same = (test: string): boolean => met.has(now.get(test) ?? "");
  const known = kept.bugs.filter(({ by }) => by === null || by.every(same));
  return {
    known,
    again: kept.bugs.filter((one) => !known.includes(one)).map(({ bug }) => bug),
    unmet,
  };
};
