import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

/** What the script prints for a `fetch-logs.sh` file of [entries]: its header, a blank line, then these. */
const report = (entries: readonly string[]): string => {
  const dir = mkdtempSync(join(tmpdir(), "wave-magic-plays-"));
  try {
    const log = join(dir, "wave-log-invented-2026-01-02.txt");
    const at = (index: number) => `2026-01-02T10:00:${String(index).padStart(2, "0")}.000Z`;
    writeFileSync(
      log,
      `Wave 0.0.0 (build 1)\nInvented phone\n\n${entries.map((entry, i) => `${at(i)} ${entry}\n`).join("")}`,
    );
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./magic-plays.ts", import.meta.url)), log],
      { encoding: "utf8", windowsHide: true },
    );
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** What [printed] says, a row's cells each: blank lines and padding left out. */
const rowsOf = (printed: string): string[][] =>
  printed
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => line.trim().split(/\s{2,}/));

const play = (rest: string) => `I MagicQueue: Magic Queue play: ${rest}`;

test("prints the recommendations' rates by start, place and genre fit, and the first songs' apart", () => {
  const printed = report([
    play("start=home place=first source=file new=no genre=unknown end=completed heard=180s"),
    play("start=home place=first source=file new=no genre=unknown end=early-skip heard=9s"),
    'I WaveTiming: Read "list songs" held JS 640 ms (12,431 rows) on /(tabs)',
    play("start=home batch=1 place=1 source=stream new=yes genre=fits end=completed heard=200s"),
    play(
      "start=home batch=1 place=2 source=file new=yes genre=differs beside=confirmed end=early-skip heard=29s",
    ),
    play("start=search batch=2 place=1 source=file new=no genre=fits end=late-skip heard=31s"),
  ]);
  assert.deepEqual(rowsOf(printed), [
    ["plays", "early skip", "discovery"],
    ["Recommendations", "3", "33%", "33%"],
    ["By start"],
    ["home", "2", "50%", "50%"],
    ["search", "1", "0%", "0%"],
    ["By place"],
    ["place 1", "2", "0%", "50%"],
    ["place 2", "1", "100%", "0%"],
    ["By genre fit (batches only)"],
    ["fits", "2", "0%", "50%"],
    ["differs", "1", "100%", "0%"],
    ["By genre beside the tag (batches only)"],
    ["confirmed", "1", "100%", "0%"],
    ["none", "2", "0%", "50%"],
    ["First song, by start"],
    ["home", "2", "50%", "0%"],
  ]);
});

test("a log of first songs alone gives the recommendations no rate", () => {
  const printed = report([
    play("start=search place=first source=file new=yes genre=fits end=completed heard=180s"),
  ]);
  assert.deepEqual(rowsOf(printed), [
    ["plays", "early skip", "discovery"],
    ["Recommendations", "0", "-", "-"],
    ["First song, by start"],
    ["search", "1", "0%", "100%"],
  ]);
});

test("a log without Magic Queue plays gives no rate", () => {
  for (const entries of [[], ["I WaveTiming: nothing"]])
    assert.equal(report(entries), "No Magic Queue plays in this log.\n");
});
