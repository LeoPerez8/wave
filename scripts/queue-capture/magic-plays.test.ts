import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

/** What the script prints for `fetch-logs.sh` files, one of each of [all]: a header, a blank line, then its entries. */
const report = (...all: readonly (readonly string[])[]): string => {
  const dir = mkdtempSync(join(tmpdir(), "wave-magic-plays-"));
  try {
    const at = (index: number) => `2026-01-02T10:00:${String(index).padStart(2, "0")}.000Z`;
    const logs = all.map((entries, which) => {
      const log = join(dir, `wave-log-invented${which}-2026-01-02.txt`);
      writeFileSync(
        log,
        `Wave 0.0.0 (build 1)\nInvented phone\n\n${entries.map((entry, i) => `${at(i)} ${entry}\n`).join("")}`,
      );
      return log;
    });
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./magic-plays.ts", import.meta.url)), ...logs],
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
    ["Recommendations played"],
    ["heard to the end", "33%"],
    ["new songs", "67%"],
    ["new songs heard to the end", "50%"],
    ["by a new artist", "-"],
    ["disliked while playing", "0"],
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

test("prints a row per log, the sessions, the songs turned down and what came of discoveries", () => {
  const rest = "source=stream new=yes genre=fits";
  const skip = play(
    `start=home batch=1 place=1 ${rest} end=early-skip heard=3s queue=0000000a artist=1 newartist=yes`,
  );
  const found = "I MagicQueue: Magic Queue discovery: start=home source=stream genre=fits";
  const printed = rowsOf(
    report(
      [skip, skip, skip],
      [
        play(`start=home batch=1 place=1 ${rest} end=completed heard=200s`),
        "I MagicQueue: Magic Queue turned down: start=home batch=1 place=2 source=file genre=fits by=removed",
        `${found} again=yes favorite=no playlist=yes download=no disliked=no`,
        `${found} again=no favorite=no playlist=no download=no disliked=no`,
      ],
    ),
  );
  const after = (title: string, rows: number) => {
    const at = printed.findIndex(([name]) => name === title);
    return printed.slice(at + 1, at + 1 + rows);
  };
  assert.deepEqual(after("By log", 2), [
    ["invented0-2026-01-02", "3", "100%", "0%"],
    ["invented1-2026-01-02", "1", "0%", "100%"],
  ]);
  assert.deepEqual(after("Sessions", 4), [
    ["sessions", "1"],
    ["songs not skipped early, median", "0"],
    ["with 3 early skips in a row", "100%"],
    ["artists per 10 songs", "3.3"],
  ]);
  assert.deepEqual(after("Turned down before playing", 1), [["removed from Up Next", "1"]]);
  assert.deepEqual(after("Seven days after a discovery", 4), [
    ["discoveries", "2"],
    ["played again by choice", "50%"],
    ["starred, in a playlist or downloaded", "50%"],
    ["disliked", "0%"],
  ]);
});

test("prints how many batch candidates have no genre, and how many Last.fm would fill", () => {
  const batch = (counts: string) => `I MagicQueue: Magic Queue batch genres: ${counts}`;
  const printed = report([
    batch("ranked=100 own=40 artist=30 none=30 lastfm=6 taken=6 own=3 artist=2 none=1 lastfm=0"),
    batch("ranked=100 own=60 artist=30 none=10 lastfm=4 taken=4 own=3 artist=0 none=1 lastfm=1"),
  ]);
  assert.deepEqual(rowsOf(printed), [
    ["Genres of batch candidates (streams only)"],
    ["batches", "2"],
    ["candidates", "200"],
    ["without a genre", "20%"],
    ["of those, Last.fm would fill", "25%"],
    ["songs taken", "10"],
    ["without a genre", "20%"],
    ["of those, Last.fm would fill", "50%"],
  ]);
});
