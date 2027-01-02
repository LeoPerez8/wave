import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  createBackgroundRuns,
  createLineBudget,
  createSoundWaits,
  createTally,
  type SoundState,
} from "./index.ts";

describe("a tally (#3390)", () => {
  test("says what took longest first, and how many were marked", () => {
    const tally = createTally("Short JS blocks", "soon after a touch");
    assert.equal(tally.take("14:02"), null);
    tally.add("a timer on /", 60);
    tally.add("SongList on /songs", 90, true);
    tally.add("SongList on /songs", 70);
    assert.equal(
      tally.take("14:02"),
      "Short JS blocks since 14:02: 3 in 220 ms (1 soon after a touch); SongList on /songs 2 in 160 ms, longest 90 ms (1 soon after a touch); a timer on / 1 in 60 ms",
    );
    assert.equal(tally.take("14:10"), null);
  });

  test("its memory and its line are bounded, and the total leaves nothing out", () => {
    const tally = createTally("Reads");
    for (let at = 0; at < 5000; at++) tally.add(`read ${at}`, 1);
    const line = tally.take("14:02")!;
    assert.match(line, /^Reads since 14:02: 5000 in 5\.0 s; /);
    assert.equal(line.split("; ").length, 1 + 12 + 1);
    assert.match(line, /; others 4988 in 5\.0 s, longest 1 ms$/);
  });
});

describe("the budget of speed lines (#3390)", () => {
  test("a burst past the minute's lines is dropped and counted by kind", () => {
    let now = 0;
    const budget = createLineBudget(() => now);
    const allowed = Array.from({ length: 50 }, () => budget.allows("JS block"));
    assert.equal(allowed.filter(Boolean).length, 20);
    assert.equal(budget.allows("library read"), false);
    now += 3000;
    assert.equal(budget.allows("JS block"), true);
    assert.equal(budget.allows("JS block"), false);
    assert.equal(
      budget.take("14:02"),
      "Speed lines dropped since 14:02: 32 (JS block 31, library read 1)",
    );
    assert.equal(budget.take("14:02"), null);
  });

  test("an hour of trouble writes at most a minute's lines each minute", () => {
    let now = 0;
    const budget = createLineBudget(() => now);
    let written = 0;
    for (; now < 3_600_000; now += 100) if (budget.allows("JS block")) written++;
    assert.ok(written <= 61 * 20, String(written));
    assert.ok(written >= 59 * 20, String(written));
  });
});

describe("tap to sound (#3390)", () => {
  const setup = () => {
    let now = 0;
    const lines: string[] = [];
    const waits = createSoundWaits({ now: () => now, write: (line) => lines.push(line) });
    const report = (state: Partial<SoundState>) =>
      waits.reported({
        isPlaying: true,
        playWhenReady: true,
        itemId: "a",
        streamed: () => false,
        ...state,
      });
    return { waits, lines, report, at: (time: number) => void (now = time) };
  };

  test("a play, a pause, a skip and a song tap each end at what they asked for", () => {
    const { waits, lines, report, at } = setup();
    report({ isPlaying: false, playWhenReady: false });
    waits.asked("play", 0);
    at(20);
    report({ isPlaying: false });
    at(80);
    report({});
    waits.asked("pause", 100);
    at(130);
    report({ isPlaying: false, playWhenReady: false });
    at(1000);
    report({});
    waits.asked("skip", 1000);
    at(1100);
    report({}); // Still the song before.
    at(1200);
    report({ itemId: "b", isPlaying: false });
    at(1400);
    report({ itemId: "b" });
    waits.asked("songTap", 2000);
    at(3800);
    report({ itemId: "c", streamed: () => true });
    assert.deepEqual(lines, ["Slow sound: song tap, streamed, 1.8 s from the tap to playing"]);
    assert.equal(
      waits.take("14:02"),
      "Tap to sound since 14:02: play, from a file 1: median 80 ms p90 80 ms; pause 1: median 30 ms p90 30 ms; skip, from a file 1: median 400 ms p90 400 ms; song tap, streamed 1: median 1.8 s p90 1.8 s",
    );
    assert.equal(waits.take("14:02"), null);
  });

  test("one never answered is unheard; a skip while paused and a replaced tap aren't counted", () => {
    const { waits, lines, report, at } = setup();
    report({});
    waits.asked("songTap", 0);
    waits.asked("skip", 10);
    at(20);
    report({ itemId: "b", isPlaying: false, playWhenReady: false });
    assert.equal(waits.take("14:02"), null);
    waits.asked("play", 30);
    at(20_000);
    report({ itemId: "b" }); // Another cause, much later.
    assert.deepEqual(lines, []);
    assert.equal(waits.take("14:02"), "Tap to sound since 14:02: unheard 1");
  });

  test("its samples are bounded", () => {
    const { waits, report, at } = setup();
    for (let tap = 0; tap < 500; tap++) {
      waits.asked("play", tap * 1000);
      at(tap * 1000 + (tap < 400 ? 900 : 50));
      report({});
    }
    assert.equal(
      waits.take("14:02"),
      "Tap to sound since 14:02: play, from a file 500: median 50 ms p90 50 ms",
    );
  });
});

test("background jobs say how many runs changed something (#3390)", () => {
  const runs = createBackgroundRuns();
  assert.equal(runs.take("14:02"), null);
  for (let run = 0; run < 12; run++) runs.ran("account sync", run === 3);
  runs.ran("scan", false);
  assert.equal(
    runs.take("14:02"),
    "Background jobs since 14:02: account sync 12 runs, 1 changed something; scan 1 run, 0 changed something",
  );
});
