/**
 * Replayed reads that wait (#1652): a background job's read runs no JS step while its wait holds
 * it (a finger down on a row with a menu), and a read that doesn't wait is never held up by one
 * that does.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { sql } from "drizzle-orm";

import { countTracks, listSongs } from "./libraryQueries.ts";
import {
  finishReplaySteps,
  readConnections,
  replayRead,
  sharedReplays,
  yieldReplaysWith,
  type AsyncSqlite,
  type AsyncSqliteResult,
  type ReplayWait,
} from "./offThreadReads.ts";
import type { LibraryDatabase } from "./database.ts";
import { addLibrary, asyncReadClient, openTestDatabase } from "./testDatabase.ts";

const library = async (tracks = 120) => {
  const db = await openTestDatabase();
  addLibrary(db, { tracks, artists: 12, albums: 20 });
  return db;
};

/** A wait that holds while [held] is true, released by `release`; it counts its asks. */
const gate = () => {
  let held = true;
  let asks = 0;
  const waiting: (() => void)[] = [];
  const stopped = Promise.withResolvers<void>();
  const wait: ReplayWait = () => {
    asks++;
    if (!held) return null;
    stopped.resolve();
    return new Promise<void>((resolve) => waiting.push(resolve));
  };
  return {
    wait,
    get asks() {
      return asks;
    },
    get waiting() {
      return waiting.length;
    },
    /**
     * Resolves once a read waits here. A test whose read itself puts the press down awaits it
     * before `release`: released first, on a slow machine, the press would then never end.
     */
    stopped: stopped.promise,
    hold: () => {
      held = true;
    },
    release: () => {
      held = false;
      for (const resolve of waiting.splice(0)) resolve();
    },
  };
};

/** Lets every pending task run: native answers, yields, timers at 0. */
const settle = async () => {
  for (let at = 0; at < 20; at++) await new Promise((resolve) => setTimeout(resolve, 0));
};

/** [read] with its passes counted. */
const counted = <A>(read: (db: LibraryDatabase) => A) => {
  const state = { passes: 0, read: (db: LibraryDatabase) => (state.passes++, read(db)) };
  return state;
};

/** Two statements, the second built from the first's rows. */
const chained = (db: LibraryDatabase) => {
  const first = db.get<{ id: number }>(sql`SELECT min(id) AS id FROM tracks`);
  return db.get<{ n: number }>(sql`SELECT count(*) AS n FROM tracks WHERE id > ${first?.id ?? 0}`);
};

test("a read that waits runs no pass until its wait lets it go, then gives the same value", async () => {
  const db = await library();
  const reads = readConnections(async () => asyncReadClient(db));
  const held = gate();
  const read = counted(chained);
  let done = false;
  const replayed = replayRead(reads, read.read, () => 0, held.wait).then((r) => {
    done = true;
    return r;
  });
  await settle();
  assert.equal(read.passes, 0, "no pass while held");
  assert.equal(done, false);
  held.release();
  assert.deepEqual((await replayed).value, chained(db));
  assert.ok(read.passes >= 2);
});

test("a press that starts between a read's passes holds its next pass", async () => {
  const db = await library();
  const reads = readConnections(async () => asyncReadClient(db));
  const held = gate();
  held.release();
  let passes = 0;
  const read = (d: LibraryDatabase) => {
    passes++;
    // The first pass misses its statement: the press goes down before the answer comes back.
    if (passes === 1) held.hold();
    return chained(d);
  };
  const replayed = replayRead(reads, read, () => 0, held.wait);
  await Promise.race([held.stopped, replayed]);
  await settle();
  assert.equal(passes, 1, "the pass after the answer waits");
  held.release();
  assert.deepEqual((await replayed).value, chained(db));
});

test("a read that waits maps a large result in no step while held", async () => {
  const db = await library(600);
  const reads = readConnections(async () => asyncReadClient(db));
  // A first run teaches the read its statements: the second fetches them ahead and maps in steps.
  await replayRead(reads, listSongs, () => 0);
  const held = gate();
  let mapped = 0;
  yieldReplaysWith(async () => {
    mapped++;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  try {
    const replayed = replayRead(reads, listSongs, () => 0, held.wait);
    await settle();
    assert.equal(mapped, 0, "no step mapped while held");
    held.release();
    assert.deepEqual((await replayed).value, listSongs(db));
  } finally {
    yieldReplaysWith(() => new Promise((resolve) => setTimeout(resolve, 0)));
  }
});

test("a read's steps that wait run no slice while held, nor hand back their value", async () => {
  let ran = 0;
  function* work(): Generator<void, number> {
    for (let step = 0; step < 3; step++) {
      ran++;
      yield;
    }
    return ran;
  }
  const held = gate();
  let done = false;
  const finished = finishReplaySteps(work(), () => 0, "job", held.wait).then((r) => {
    done = true;
    return r;
  });
  await settle();
  assert.equal(ran, 0);
  held.release();
  assert.equal((await finished).value, 3);
  // Held again after its last slice: its caller's code waits too.
  const again = gate();
  again.release();
  let slices = 0;
  function* two(): Generator<void, number> {
    slices++;
    again.hold();
    yield;
    return slices;
  }
  const second = finishReplaySteps(two(), () => Infinity, "job", again.wait).then(() => {
    done = true;
  });
  done = false;
  await settle();
  assert.equal(done, false, "the value waits for the press to end");
  again.release();
  await second;
  assert.equal(done, true);
});

test("a read that doesn't wait isn't held up behind reads that do", async () => {
  const db = await library();
  const reads = readConnections(async () => asyncReadClient(db));
  const held = gate();
  // Both read connections busy with a held read (Home mix inputs and the taste profile).
  const background = [
    replayRead(reads, counted(chained).read, () => 0, held.wait),
    replayRead(reads, counted(countTracks).read, () => 0, held.wait),
  ];
  await settle();
  assert.equal(held.waiting, 2);
  // The menu's own read goes on.
  const menu = await replayRead(reads, chained, () => 0);
  assert.deepEqual(menu.value, chained(db));
  assert.equal(held.waiting, 2, "the held reads still wait");
  held.release();
  const [a, b] = (await Promise.all(background)) as [
    Awaited<(typeof background)[0]>,
    Awaited<(typeof background)[1]>,
  ];
  assert.deepEqual(a.value, chained(db));
  assert.equal(b.value, 120);
});

test("a shared read waits only when every caller's read waits", async () => {
  const db = await library();
  const reads = readConnections(async () => asyncReadClient(db));
  const replays = sharedReplays(reads, () => 0);
  const held = gate();
  // A background job and a screen ask for the same read at once: the screen's doesn't wait.
  const [job, screen] = await Promise.all([replays(chained, held.wait), replays(chained)]);
  assert.deepEqual(job.value, chained(db));
  assert.deepEqual(screen.value, chained(db));
  assert.equal(held.waiting, 0);
  // Two background jobs: it waits.
  let done = false;
  const both = Promise.all([replays(chained, held.wait), replays(chained, held.wait)]).then(
    (r) => ((done = true), r),
  );
  await settle();
  assert.equal(done, false);
  held.release();
  const [one, two] = await both;
  assert.deepEqual(one.value, two.value);
});

test("a screen joining a job's read still in line behind parked jobs has it now (#2612)", async () => {
  const db = await library();
  const replays = sharedReplays(
    readConnections(async () => asyncReadClient(db), 1),
    () => 0,
  );
  const held = gate();
  const parked = replays(countTracks, held.wait);
  await settle();
  const job = replays(chained, held.wait);
  const screen = await Promise.race([replays(chained), settle().then(() => null)]);
  assert.deepEqual(screen?.value, chained(db));
  assert.deepEqual((await job).value, chained(db));
  held.release();
  await parked;
});

/** [db]'s read client, counting the statements it was sent and the row sets it handed back. */
const countingClient = (db: Awaited<ReturnType<typeof library>>) => {
  const inner = asyncReadClient(db);
  const counts = { sent: 0, fetched: 0 };
  const client: AsyncSqlite = {
    execAsync: (statements) => inner.execAsync(statements),
    prepareAsync: async (sql) => {
      const statement = await inner.prepareAsync(sql);
      const fetched = <R>(result: AsyncSqliteResult<R>): AsyncSqliteResult<R> => ({
        getAllAsync: () => (counts.fetched++, result.getAllAsync()),
      });
      return {
        executeAsync: async (params) => (
          counts.sent++,
          fetched(await statement.executeAsync(params))
        ),
        executeForRawResultAsync: async (params) => (
          counts.sent++,
          fetched(await statement.executeForRawResultAsync(params))
        ),
        finalizeAsync: () => statement.finalizeAsync(),
      };
    },
  };
  return { client, counts };
};

test("a press that starts while a read is out sends it no statement and takes no rows", async () => {
  const db = await library();
  const { client, counts } = countingClient(db);
  const reads = readConnections(async () => client);
  const held = gate();
  held.release();
  let passes = 0;
  const read = (d: LibraryDatabase) => {
    passes++;
    // The press goes down as the first pass asks for its first statement.
    if (passes === 1) held.hold();
    return chained(d);
  };
  const replayed = replayRead(reads, read, () => 0, held.wait);
  await Promise.race([held.stopped, replayed]);
  await settle();
  // The rows a large statement comes back with are made into values on the JS thread: none are.
  assert.deepEqual(counts, { sent: 0, fetched: 0 });
  held.release();
  assert.deepEqual((await replayed).value, chained(db));
  assert.ok(counts.fetched >= 2);
});

test("an answer under way when the press goes down hands back no rows until it ends", async () => {
  const db = await library();
  const { client, counts } = countingClient(db);
  const held = gate();
  held.release();
  let pressed = false;
  // The press goes down once the statement went to SQLite, before its rows came back.
  const pressing: AsyncSqlite = {
    execAsync: (statements) => client.execAsync(statements),
    prepareAsync: async (sql) => {
      const statement = await client.prepareAsync(sql);
      return {
        ...statement,
        executeAsync: async (params) => {
          const result = await statement.executeAsync(params);
          if (!pressed) held.hold();
          pressed = true;
          return result;
        },
      };
    },
  };
  const reads = readConnections(async () => pressing);
  const replayed = replayRead(reads, chained, () => 0, held.wait);
  await Promise.race([held.stopped, replayed]);
  await settle();
  assert.equal(counts.sent, 1, "no statement after the press went down");
  assert.equal(counts.fetched, 0, "the answer's rows wait");
  held.release();
  assert.deepEqual((await replayed).value, chained(db));
});

test("a read finds a spare with both jobs parked and the first spare on a long read (#2612)", async () => {
  const db = await library();
  const reads = readConnections(async () => asyncReadClient(db));
  const held = gate();
  const jobs = [
    replayRead(reads, chained, () => 0, held.wait),
    replayRead(reads, countTracks, () => 0, held.wait),
  ];
  await settle();
  assert.equal(held.waiting, 2);
  const screen = Promise.withResolvers<void>();
  const long = reads.snapshot(() => screen.promise);
  const menu = await Promise.race([
    replayRead(reads, countTracks, () => 0),
    settle().then(() => null),
  ]);
  assert.equal(menu?.value, 120, "the menu's read doesn't wait for the screen's");
  screen.resolve();
  held.release();
  await Promise.all([...jobs, long]);
});

test("a connection that fails to open or a read that throws lets the reads in line go on (#2612)", async () => {
  const db = await library();
  let opens = 0;
  const reads = readConnections(async () => {
    if (++opens === 1) throw new Error("can't open");
    return asyncReadClient(db);
  }, 1);
  const outcomes = await Promise.race([
    Promise.allSettled([
      replayRead(reads, countTracks, () => 0),
      reads.snapshot(() => {
        throw new Error("broken read");
      }),
      replayRead(
        reads,
        countTracks,
        () => 0,
        () => Promise.reject(new Error("broken wait")),
      ),
      replayRead(reads, chained, () => 0),
    ]),
    settle()
      .then(() => settle())
      .then(() => null),
  ]);
  assert.deepEqual(
    outcomes?.map((outcome) => outcome.status),
    ["rejected", "rejected", "rejected", "fulfilled"],
  );
});

test("a wait that ends after its read did leaves the connection to the next reads (#2612)", async () => {
  const db = await library();
  const reads = readConnections(async () => asyncReadClient(db), 1);
  let lift!: () => void;
  const finger = new Promise<void>((resolve) => (lift = resolve));
  await reads.snapshot(async (_query, park) => void park?.(finger));
  assert.equal((await replayRead(reads, countTracks, () => 0)).value, 120);
  lift();
  await settle();
  assert.deepEqual((await replayRead(reads, chained, () => 0)).value, chained(db));
});
