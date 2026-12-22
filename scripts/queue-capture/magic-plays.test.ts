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

const play = (rest: string) => `I MagicQueue: Magic Queue play: ${rest}`;

test("prints plays, early skips and discoveries in total and by start, place and genre fit", () => {
  const printed = report([
    play("start=home place=first source=file new=no genre=unknown end=completed heard=180s"),
    'I WaveTiming: Read "list songs" held JS 640 ms (12,431 rows) on /(tabs)',
    play("start=home batch=1 place=1 source=stream new=yes genre=fits end=completed heard=200s"),
    play("start=home batch=1 place=2 source=stream new=yes genre=differs end=early-skip heard=29s"),
    play("start=search batch=2 place=1 source=file new=no genre=fits end=late-skip heard=31s"),
  ]);
  const rows = printed.split("\n").map((line) => line.trim().split(/\s{2,}/));
  const has = (...row: string[]) =>
    assert.ok(
      rows.some((each) => each.join("|") === row.join("|")),
      `${row.join(" ")} in\n${printed}`,
    );
  has("Total", "4", "25%", "25%");
  has("home", "3", "33%", "33%");
  has("search", "1", "0%", "0%");
  has("first song", "1", "0%", "0%");
  has("place 1", "2", "0%", "50%");
  has("place 2", "1", "100%", "0%");
  has("fits", "2", "0%", "50%");
  has("differs", "1", "100%", "0%");
});

test("a log without Magic Queue plays gives no rate", () => {
  for (const entries of [[], ["I WaveTiming: nothing"]])
    assert.equal(report(entries), "No Magic Queue plays in this log.\n");
});
