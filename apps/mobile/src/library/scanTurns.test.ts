/**
 * A scan's turns on a virtual clock: the real turn schedulers, scan saves and genre pass, with
 * invented costs. It counts turns, windows and order, and says nothing of a phone's time.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createBackgroundWork } from "@wave/core";
import { startGenrePass } from "@wave/client/genreClassifier";
import { addTrack, openTestDatabase } from "@wave/client/testing";
import * as Effect from "effect/Effect";
import { createStartupWork } from "../lib/startupWork.ts";
import { shareSlicesWith, type Turn } from "../lib/stepped.ts";
import { runTestPromise } from "../lib/steppedTesting.ts";
import { meterScan, saveScanBatch, scanSavePace } from "./startupJobs.ts";

type Store = Parameters<typeof saveScanBatch>[0];
type Input = Parameters<typeof saveScanBatch>[1];

const FRAME = 1000 / 60;
/** Invented: one save's fixed cost and each file's, which keep the pace at one or two files. */
const SAVE_MS = 10;
const FILE_MS = 9;
/** Invented: one database step of a classification. */
const GENRE_MS = 12;

const drain = async () => {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** One thread: timers and frames run in due order, and work moves the clock. */
const world = (frameMs = FRAME) => {
  let now = 0;
  let next = 0;
  let settled = true;
  let windows = 0;
  let sampling = false;
  const due = new Map<number, { at: number; run: () => void }>();
  const listeners = new Set<() => void>();
  const at = (time: number, run: () => void) => {
    const id = ++next;
    due.set(id, { at: time, run });
    return id;
  };
  const background = createBackgroundWork({
    now: () => now,
    schedule: (ms, run) => {
      const id = at(now + ms, run);
      return () => void due.delete(id);
    },
  });
  const startup = createStartupWork({
    now: () => now,
    intervalMs: () => frameMs,
    isSettled: () => settled,
    interacting: () => !background.quiet(),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    request: (run) => {
      // The first frame asked for since the last turn starts another wait for quiet.
      if (!sampling) windows++;
      sampling = true;
      return at((Math.floor(now / frameMs) + 1) * frameMs, run);
    },
    cancel: (id) => void due.delete(id),
    whenFree: background.whenFree,
  });
  const turnFrom = (take: (run: () => void) => () => void): Turn =>
    Effect.callback<void>((resume) => {
      const cancel = take(() => {
        sampling = false;
        resume(Effect.void);
      });
      return Effect.sync(cancel);
    });
  return {
    background,
    startup,
    now: () => now,
    windows: () => windows,
    work: (ms: number) => {
      now += ms;
    },
    at,
    settle: (value: boolean) => {
      settled = value;
      for (const listener of listeners) listener();
    },
    /** What main had: each turn needs its own quiet frames. Against the scan's shared windows. */
    turns: {
      before: turnFrom(startup.whenFree),
      after: turnFrom(startup.whenFreeInWindow),
    },
    freeTurn: () => new Promise<void>((resolve) => void background.whenFree(resolve)),
    run: async (done: () => boolean) => {
      await drain();
      while (!done()) {
        let first: [number, { at: number; run: () => void }] | undefined;
        for (const entry of due)
          if (first === undefined || entry[1].at < first[1].at) first = entry;
        assert.ok(first, "nothing left to run");
        due.delete(first[0]);
        now = Math.max(now, first[1].at);
        first[1].run();
        await drain();
      }
    },
  };
};
type World = ReturnType<typeof world>;

const files = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    path: `/Music/${i}.mp3`,
    sizeBytes: i,
    durationMs: 1000,
    title: `Song ${i}`,
    artist: "Artist",
  })) as unknown as Input["read"];

const scan = (
  w: World,
  arm: "before" | "after",
  count: number,
  saved: Set<string> = new Set(),
  batchSize = 500,
) => {
  const saves: { at: number; files: number }[] = [];
  const store = {
    saveBatch: (tracks: readonly { path: string }[]) =>
      Effect.sync(() => {
        saves.push({ at: w.now(), files: tracks.length });
        w.work(SAVE_MS + FILE_MS * tracks.length);
        for (const track of tracks) saved.add(track.path);
        return { starred: [], trackIds: [] };
      }),
  } as unknown as Store;
  const meter = meterScan(w.now);
  const turn = meter.counted(w.turns[arm]);
  const pace = scanSavePace(w.now, 2);
  const read = files(count).filter((file) => !saved.has(file.path));
  const controller = new AbortController();
  const stopSharing = shareSlicesWith(w.background.runSlice);
  let over = false;
  const ended = runTestPromise(
    Effect.gen(function* () {
      for (let start = 0; start < read.length; start += batchSize)
        yield* saveScanBatch(
          store,
          { missing: [], read: read.slice(start, start + batchSize), isIndexed: () => false },
          [],
          turn,
          undefined,
          pace,
        );
    }),
    { signal: controller.signal },
  ).then(
    () => "done" as const,
    () => "stopped" as const,
  );
  void ended.then(() => {
    over = true;
    stopSharing();
  });
  return { saves, saved, meter, over: () => over, stop: () => controller.abort(), ended };
};

const genres = async (w: World, songs: number, idle: () => boolean, steps = 4) => {
  const db = await openTestDatabase();
  for (let i = 0; i < songs; i++) addTrack(db, { title: `Pending ${i}`, artist: `Artist ${i}` });
  const classified: number[] = [];
  const pass = startGenrePass({
    db,
    sources: [],
    streamedSongs: () => new Map(),
    enabled: () => true,
    idle,
    classifier: {
      classify: async () => {
        for (let step = 0; step < steps; step++) {
          await w.freeTurn();
          w.work(GENRE_MS);
        }
        classified.push(w.now());
        return {} as never;
      },
    },
    sleep: async (ms) => {
      if (ms > 0) await new Promise<void>((resolve) => void w.at(w.now() + ms, resolve));
      await w.freeTurn();
    },
  });
  return { pass, classified };
};

test("10,000 files with genres pending: fewer quiet windows, the same saves", async (t) => {
  const arm = async (kind: "before" | "after") => {
    const w = world();
    let running = true;
    const { classified } = await genres(w, 200, () => kind === "before" || !running, 120);
    const scanned = scan(w, kind, 10_000);
    await w.run(scanned.over);
    running = false;
    const during = classified.length;
    const result = {
      saved: scanned.saved.size,
      saves: scanned.saves.length,
      turns: scanned.meter.waits().turns,
      windows: w.windows(),
      genresDuring: during,
    };
    await w.run(() => classified.length === 200);
    return result;
  };
  const before = await arm("before");
  const after = await arm("after");
  t.diagnostic(`before ${JSON.stringify(before)}`);
  t.diagnostic(`after ${JSON.stringify(after)}`);
  assert.equal(before.saved, 10_000);
  assert.equal(after.saved, 10_000);
  assert.ok(before.genresDuring > 0);
  assert.equal(after.genresDuring, 0);
  assert.ok(after.windows * 2 < before.windows, "a window serves several saves");
  assert.ok(after.windows > after.saves / 10, "and is still bounded");
});

test("a touch stops the saves at once, until the screen is quiet again", async () => {
  const w = world();
  const scanned = scan(w, "after", 200);
  let touchedAt = 0;
  w.at(1_000, () => {
    touchedAt = w.now();
    w.background.touchStarted();
  });
  w.at(1_300, () => w.background.touchEnded());
  await w.run(scanned.over);
  const next = scanned.saves.find((save) => save.at > touchedAt)!;
  assert.ok(next.at >= 1_300 + 400, `saved again at ${next.at}`);
  assert.equal(scanned.saved.size, 200);
});

test("a transition stops the saves at once, until a fresh quiet window", async () => {
  const w = world();
  const scanned = scan(w, "after", 200);
  let movedAt = 0;
  w.at(1_000, () => {
    movedAt = w.now();
    w.settle(false);
  });
  w.at(1_500, () => w.settle(true));
  await w.run(scanned.over);
  const next = scanned.saves.find((save) => save.at > movedAt)!;
  assert.ok(next.at >= 1_500 + 3 * FRAME, `saved again at ${next.at}`);
});

test("other startup jobs take every other turn during a scan, and none waits longer than before", async () => {
  const arm = async (kind: "before" | "after") => {
    const w = world();
    const scanned = scan(w, kind, 600);
    const ran: { asked: number; at: number; savesBetween: number }[] = [];
    const job = (left: number) => {
      const asked = w.now();
      const saves = scanned.saves.length;
      w.startup.whenFree(() => {
        ran.push({ asked, at: w.now(), savesBetween: scanned.saves.length - saves });
        w.work(8);
        if (left > 1) job(left - 1);
      });
    };
    for (let i = 0; i < 4; i++) job(40);
    await w.run(() => scanned.over() && ran.length === 160);
    return { ran, longest: Math.max(...ran.map((it) => it.at - it.asked)) };
  };
  const before = await arm("before");
  const after = await arm("after");
  assert.ok(after.ran.every((it) => it.savesBetween <= 1));
  assert.ok(after.longest <= before.longest + FRAME, `${after.longest} against ${before.longest}`);
});

test("jobs that ask for their next turn forever don't keep a scan from its own", async () => {
  const w = world(1000 / 120);
  const scanned = scan(w, "after", 60);
  let ran = 0;
  const forever = () =>
    void w.startup.whenFree(() => {
      ran++;
      w.work(8);
      forever();
    });
  forever();
  forever();
  await w.run(() => scanned.over() || w.now() > 60_000);
  assert.equal(scanned.saved.size, 60, `${ran} turns went to the other jobs`);
  assert.ok(ran > 0);
});

test("a cancelled scan keeps its saves, lets genres go on, and the next start saves only the rest", async () => {
  const w = world();
  let running = true;
  const { classified } = await genres(w, 30, () => !running);
  const first = scan(w, "after", 300);
  await w.run(() => first.saved.size >= 100);
  first.stop();
  await w.run(first.over);
  assert.equal(await first.ended, "stopped");
  const kept = first.saved.size;
  assert.ok(kept < 300);
  assert.equal(classified.length, 0);
  running = false;
  await w.run(() => classified.length === 30);
  assert.equal(first.saved.size, kept, "nothing is saved after the cancel");

  // Wave starts again: new schedulers and a new pass, over what was saved.
  const again = world();
  let rescanning = true;
  const resumed = await genres(again, 30, () => !rescanning);
  const second = scan(again, "after", 300, first.saved);
  await again.run(second.over);
  assert.equal(
    second.saves.reduce((sum, save) => sum + save.files, 0),
    300 - kept,
  );
  assert.equal(second.saved.size, 300);
  assert.equal(resumed.classified.length, 0);
  rescanning = false;
  await again.run(() => resumed.classified.length === 30);
});

test("the meter tells a wait for files from a wait for a turn", async () => {
  let now = 0;
  const meter = meterScan(() => now);
  const turn = meter.counted(
    Effect.sync(() => {
      now += 30;
    }),
  );
  await runTestPromise(turn);
  meter.awaitingFiles();
  now += 200;
  meter.filesCame();
  now += 50; // Reconciling: neither.
  assert.deepEqual(meter.waits(), { readingMs: 200, turns: 1, turnWaitMs: 30 });
});
