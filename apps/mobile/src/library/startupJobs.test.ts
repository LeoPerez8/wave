import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { runTestPromise, runTestSync } from "../lib/steppedTesting.ts";
import { capGentleSteps } from "../lib/stepped.ts";
import {
  finishPlaylistImport,
  planLinkImport,
  startPlaylistImport,
  type YtAlbumSong,
} from "@wave/core";
import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
import { createFastAgainFixture } from "@wave/client/testing/fastAgainFixture";
import { traceQueries } from "@wave/client/testing";
import { finishLinkImport, resumePlaylistImportJobs } from "./startupJobs.ts";

// These tests count the turns work takes, on a clock too fast to end a slice: 512 steps a slice.
capGentleSteps(512);
const root = fileURLToPath(new URL("../../../../", import.meta.url));

test("resuming playlist imports takes turns only for imports underway", async () => {
  const plan = planLinkImport<YtAlbumSong, never>(
    {
      service: "spotify",
      playlist: { title: "Resume", artworkUrl: null, total: 0, truncated: false, songs: [] },
    },
    [],
  );
  const importing = startPlaylistImport(plan, { playlistId: 1, name: "Resume" });
  const { job: done } = finishPlaylistImport(importing);
  const turns: number[] = [];
  const resumed: number[] = [];

  await resumePlaylistImportJobs([done, importing], {
    current: () => true,
    turn: async () => {
      turns.push(1);
    },
    resume: async (job) => {
      resumed.push(job.playlistId);
    },
  });

  assert.deepEqual(turns, [1]);
  assert.deepEqual(resumed, [1]);
});

test("link imports append ti's songs in 100-song transactions, one per turn, keeping order, stopping on replacement and resuming idempotently", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const made = runTestSync(store.createPlaylist("Resume", []));
    const titles = Array.from({ length: 250 }, (_, i) => `Song ${i}`);
    const plan = planLinkImport<YtAlbumSong, never>(
      {
        service: "spotify",
        playlist: {
          title: "Resume",
          artworkUrl: null,
          total: titles.length,
          truncated: false,
          songs: titles.map((title) => ({
            title,
            artists: ["A"],
            album: null,
            durationMs: 1000,
          })),
        },
      },
      [],
    );
    const job = startPlaylistImport(plan, { playlistId: made.playlistId, name: made.name });
    const appends: number[] = [];
    const counted: typeof store = {
      ...store,
      addToPlaylist: (id, songs) => {
        appends.push(songs.length);
        return store.addToPlaylist(id, songs);
      },
    };
    let active = true;
    // Replaced once the first transaction landed.
    const turn = Effect.sync(() => {
      if (appends.length === 1) active = false;
    });
    let published = 0;
    const stopped = traceQueries(fixture.db, () =>
      runTestSync(
        finishLinkImport(
          counted,
          job,
          turn,
          () => active,
          () => published++,
        ),
      ),
    );
    assert.equal(stopped.result, null);
    assert.deepEqual(appends, [100]);
    assert.equal(published, 1); // A partial import is visible even when cancellation prevents completion.
    assert.equal(runTestSync(store.getPlaylist(made.playlistId))!.items.length, 100);
    active = true;
    appends.length = 0;
    const done = runTestSync(finishLinkImport(counted, job, Effect.void, () => active));
    assert.equal(done?.state.kind, "done");
    assert.deepEqual(appends, [100, 100, 50]);
    const songs = runTestSync(store.getPlaylist(made.playlistId))!.items;
    assert.deepEqual(
      songs.map((item) => (item.source === "library" ? "library" : item.song.title)),
      titles,
    );
    runTestSync(finishLinkImport(store, job, Effect.void, () => active));
    assert.equal(runTestSync(store.getPlaylist(made.playlistId))!.items.length, 250);
  } finally {
    fixture.close();
  }
});

test("a link import tells how many of its songs have landed, before the first slice and after each", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const made = runTestSync(store.createPlaylist("Counted", []));
    const titles = Array.from({ length: 250 }, (_, i) => `Song ${i}`);
    const plan = planLinkImport<YtAlbumSong, never>(
      {
        service: "spotify",
        playlist: {
          title: "Counted",
          artworkUrl: null,
          total: titles.length,
          truncated: false,
          songs: titles.map((title) => ({ title, artists: ["A"], album: null, durationMs: 1000 })),
        },
      },
      [],
    );
    const job = startPlaylistImport(plan, { playlistId: made.playlistId, name: made.name });
    const told: [number, number][] = [];
    runTestSync(
      finishLinkImport(
        store,
        job,
        Effect.void,
        () => true,
        () => {},
        (added, total) => told.push([added, total]),
      ),
    );
    assert.deepEqual(told, [
      [0, 250],
      [100, 250],
      [200, 250],
      [250, 250],
    ]);
  } finally {
    fixture.close();
  }
});

test("Liked Songs' stars and favorites without a file go in 100-row writes per turn, and queue no download", async () => {
  const { dispatchLibraryFavorites } = await import("./startupJobs.ts");
  const favorites = {
    star: Array.from({ length: 250 }, (_, i) => i + 1),
    withoutFile: Array.from({ length: 230 }, (_, i) => ({
      id: `yt:v${i}`,
      song: {
        source: "stream" as const,
        song: {
          videoId: `v${i}`,
          title: `Liked ${i}`,
          artists: ["A"],
          album: null,
          durationMs: 1000,
          artworkUrl: null,
          explicit: false,
        },
      },
    })),
  };
  const run = async (stopAfter: number) => {
    const events: string[] = [];
    let turns = 0;
    const done = await dispatchLibraryFavorites(favorites, {
      turn: async () => {
        turns++;
      },
      current: () => turns <= stopAfter,
      star: async (ids) => {
        events.push(`star ${ids.length} from ${ids[0]}`);
      },
      starWithoutFile: async (list) => {
        events.push(`pend ${list.length} from ${list[0]!.id.slice(3)}`);
      },
    });
    return { done, events, turns };
  };
  const whole = await run(Infinity);
  assert.equal(whole.done, true);
  assert.deepEqual(whole.events, [
    "star 100 from 1",
    "star 100 from 101",
    "star 50 from 201",
    "pend 100 from v0",
    "pend 100 from v100",
    "pend 30 from v200",
  ]);
  // Every write waits for its own turn.
  assert.equal(whole.turns, 6);
  // A read refreshed or deleted meanwhile stops at the next turn.
  const stopped = await run(2);
  assert.equal(stopped.done, false);
  assert.deepEqual(stopped.events, ["star 100 from 1", "star 100 from 101"]);
});

test("actual startup jobs cannot read before global settlement; navigation pauses scan steps and abort gives up pending turns", async () => {
  const { createStartupWork } = await import("../lib/startupWork.ts");
  const { createTimingSession } = await import("../lib/timingSession.ts");
  const { readScanIndex, checkDuplicateFiles } = await import("./startupJobs.ts");
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    let now = 0,
      next = 0;
    const frames = new Map<number, () => void>(),
      tasks = new Map<number, () => void>();
    const session = createTimingSession({
      now: () => now,
      wallNow: () => now,
      write: () => {},
      context: () => ({ background: [], offline: true }),
      build: () => ({ version: "test", commit: "test" }),
      later: () => {},
    });
    const work = createStartupWork({
      now: () => now,
      isSettled: session.isSettled,
      subscribe: session.onSettled,
      request: (run) => {
        frames.set(++next, run);
        return next;
      },
      cancel: (id) => {
        frames.delete(id);
      },
      whenFree: (run) => {
        tasks.set(++next, run);
        const id = next;
        return () => {
          tasks.delete(id);
        };
      },
    });
    const turn = Effect.callback<void>((resume) => {
      const cancel = work.whenFree(() => resume(Effect.void));
      return Effect.sync(cancel);
    });
    const controller = new AbortController();
    const cold = session.routeCommitted("/")!;
    const first = traceQueries(fixture.db, () =>
      runTestPromise(readScanIndex(store, ["/Music"], turn), { signal: controller.signal }),
    );
    assert.equal(first.queries.length, 0);
    assert.equal(frames.size, 0);
    assert.equal(tasks.size, 0);
    session.content(cold);
    session.frame(cold);
    assert.equal(frames.size, 0);
    session.end(cold);
    for (let i = 0; i < 4; i++) {
      now += 16;
      const due = [...frames.values()];
      frames.clear();
      for (const run of due) run();
    }
    const navigation = session.begin("push", "/settings");
    assert.equal(tasks.size, 0);
    controller.abort();
    await assert.rejects(first.result);
    assert.equal(frames.size, 0);
    session.response(navigation);
    session.frame(navigation);
    session.content(navigation);
    session.end(navigation);
    let finished = false;
    const result = runTestPromise(
      Effect.gen(function* () {
        const index = yield* readScanIndex(store, ["/Music"], turn);
        const duplicates = yield* checkDuplicateFiles(store, turn, () =>
          Effect.die("no pairs expected"),
        );
        return { index, duplicates };
      }),
    ).then((value) => {
      finished = true;
      return value;
    });
    for (let i = 0; i < 100; i++) {
      if (finished) break;
      now += 16;
      const due = [...frames.values()];
      frames.clear();
      for (const run of due) run();
      const task = tasks.entries().next().value;
      if (task) {
        tasks.delete(task[0]);
        task[1]();
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(finished, true);
    const done = await result;
    assert.equal(done.index.known.length, 980);
    assert.equal(done.index.indexed.size, 980);
    assert.deepEqual(done.duplicates, {
      outcomes: [],
      downloads: [],
      albumVersions: [],
      changed: [],
    });
    assert.equal(tasks.size, 0);
    assert.equal(frames.size, 0);
    work.dispose();
  } finally {
    fixture.close();
  }
});

const scanned = async (
  path: string,
  title: string,
  tags: { readonly artist?: string; readonly album?: string } = {},
  artworkHash: string | null = null,
) => {
  const { normalizeTrack } = await import("@wave/core");
  return {
    ...normalizeTrack({ path, title, artist: "A", album: "Album", durationMs: 180000, ...tags }),
    sizeBytes: 1000,
    modifiedAt: 1,
    sampleRate: 44100,
    bitrateKbps: 320,
    artworkHash,
    hasLyrics: false,
    explicit: "clean" as const,
  };
};

test("scan saves 100-file slices, one transaction per turn with artwork first, keeping moved identity and a retry after interruption", async () => {
  const { saveScanBatch } = await import("./startupJobs.ts");
  const hundred = { size: () => 100, took: () => {}, now: () => 0 };
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const old = await scanned("/Startup/old.mp3", "Moved");
    const [movedId] = runTestSync(store.saveBatch([old], [], [], { linkEntries: false })).trackIds;
    const read = [
      ...(await Promise.all(
        Array.from({ length: 249 }, (_, i) => scanned(`/Startup/added-${i}.mp3`, `Added ${i}`)),
      )),
      { ...old, path: "/Startup/moved.mp3" },
    ];
    const art = { hash: "cover", path: "/covers/c.jpg", thumbPath: "/covers/c.t.jpg", palette: {} };
    const saves: { tracks: number; artwork: number; moves: number }[] = [];
    const counted: typeof store = {
      ...store,
      saveBatch: (tracks, artwork, moves = [], options) => {
        saves.push({ tracks: tracks.length, artwork: artwork.length, moves: moves.length });
        return store.saveBatch(tracks, artwork, moves, options);
      },
    };
    const turns: (() => void)[] = [];
    const turn = Effect.callback<void>((resume) => {
      const run = () => resume(Effect.void);
      turns.push(run);
      return Effect.sync(() => {
        const i = turns.indexOf(run);
        if (i >= 0) turns.splice(i, 1);
      });
    });
    const controller = new AbortController();
    const saving = runTestPromise(
      saveScanBatch(
        counted,
        { missing: [old], read, isIndexed: () => false },
        [art],
        turn,
        undefined,
        hundred,
      ),
      { signal: controller.signal },
    );
    // Reconciliation's CPU steps take their own turns before any write.
    for (let i = 0; i < 20 && saves.length === 0; i++) {
      turns.shift()!();
      await new Promise((resolve) => setImmediate(resolve));
    }
    // One transaction per turn: the first 100-file slice, with the batch's artwork.
    assert.deepEqual(saves, [{ tracks: 100, artwork: 1, moves: 0 }]);
    assert.equal(runTestSync(store.knownFiles(["/Startup"])).length, 101);
    controller.abort();
    await assert.rejects(saving);
    assert.equal(turns.length, 0);
    saves.length = 0;
    const retried = runTestSync(
      saveScanBatch(
        counted,
        {
          missing: [old],
          read,
          isIndexed: (p) => /^\/Startup\/added-(\d|[1-9]\d)\.mp3$/.test(p),
        },
        [],
        Effect.void,
        undefined,
        hundred,
      ),
    );
    assert.equal(retried.count, 250);
    assert.deepEqual(saves, [
      { tracks: 100, artwork: 0, moves: 0 },
      { tracks: 100, artwork: 0, moves: 0 },
      { tracks: 50, artwork: 0, moves: 1 },
    ]);
    assert.equal(runTestSync(store.songsByIds([movedId!]))[0]!.path, "/Startup/moved.mp3");
    assert.equal(runTestSync(store.knownFiles(["/Startup"])).length, 250);
    // Artwork alone (read files that saved nothing) still gets its own transaction.
    saves.length = 0;
    runTestSync(
      saveScanBatch(counted, { missing: [], read: [], isIndexed: () => true }, [art], Effect.void),
    );
    assert.deepEqual(saves, [{ tracks: 0, artwork: 1, moves: 0 }]);
  } finally {
    fixture.close();
  }
});

test("a slow scan save makes the next slice smaller, so each stays near Core's slice budget", async () => {
  const { saveScanBatch, scanSavePace } = await import("./startupJobs.ts");
  const { SCAN_SLICE_BUDGET_MS } = await import("@wave/core");
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const read = await Promise.all(
      Array.from({ length: 60 }, (_, i) => scanned(`/Paced/${i}.mp3`, `Paced ${i}`)),
    );
    // Each file takes a quarter of the budget to save, on this clock.
    let clock = 0;
    const sizes: number[] = [];
    const slow: typeof store = {
      ...store,
      saveBatch: (tracks, artwork, moves = [], options) => {
        sizes.push(tracks.length);
        clock += (tracks.length * SCAN_SLICE_BUDGET_MS) / 4;
        return store.saveBatch(tracks, artwork, moves, options);
      },
    };
    const pace = scanSavePace(() => clock, 20);
    runTestSync(
      saveScanBatch(
        slow,
        { missing: [], read, isIndexed: () => false },
        [],
        Effect.void,
        undefined,
        pace,
      ),
    );
    // 20 files take 150 ms: the next slice is the 4 the budget holds, then it keeps within a
    // file of the budget (a 5-file slice takes 37.5 ms, a 4-file one exactly the budget).
    assert.equal(sizes[0], 20);
    assert.equal(sizes[1], 4);
    assert.ok(
      sizes.slice(1).every((size) => size === 4 || size === 5),
      `${sizes}`,
    );
    assert.equal(
      sizes.reduce((sum, size) => sum + size, 0),
      60,
    );
    assert.ok(pace.size() === 4 || pace.size() === 5);
  } finally {
    fixture.close();
  }
});

test("duplicate jobs read audio pair by pair, retain the older track and recover safely from native failure", async () => {
  const { checkDuplicateFiles } = await import("./startupJobs.ts");
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const files = [
      await scanned("/Startup/pair.mp3", "Pair"),
      await scanned("/Startup/pair.m4a", "Pair"),
    ];
    const saved = runTestSync(store.saveBatch(files, [], [], { linkEntries: false }));
    const failing = checkDuplicateFiles(store, Effect.void, () => Effect.fail("native failure"));
    assert.throws(() => runTestSync(failing), /native failure/);
    assert.equal(runTestSync(store.songsByIds(saved.trackIds)).length, 2);
    const paths: (readonly string[])[] = [];
    let turns = 0;
    const checked = runTestSync(
      checkDuplicateFiles(
        store,
        Effect.sync(() => {
          turns++;
        }),
        (pair) => {
          paths.push(pair);
          return Effect.succeed([180000, 180000]);
        },
      ),
    );
    assert.deepEqual(paths, [["/Startup/pair.m4a", "/Startup/pair.mp3"]]);
    assert.deepEqual(checked.changed, saved.trackIds);
    assert.equal(runTestSync(store.songsByIds(saved.trackIds)).length, 1);
    assert.ok(turns >= 5);
    assert.deepEqual(
      runTestSync(checkDuplicateFiles(store, Effect.void, () => Effect.die("unexpected read"))),
      { outcomes: [], downloads: [], albumVersions: [], changed: [] },
    );
  } finally {
    fixture.close();
  }
});

test("a downloaded music video the Library has on an album gives way to the album's Track", async () => {
  const { checkDuplicateFiles } = await import("./startupJobs.ts");
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    // A tester's "Jumpsuit": Trench's track, then a download of the official video, no album.
    const tags = { artist: "twenty one pilots" };
    const album = {
      ...(await scanned("/Music/Trench/01 Jumpsuit.m4a", "Jumpsuit", { ...tags, album: "Trench" })),
      durationMs: 238_655,
    };
    const video = {
      ...(await scanned("/Music/Wave/Jumpsuit.m4a", "Jumpsuit", { ...tags, album: "" })),
      durationMs: 298_609,
      videoId: "UOUBW8bkjQ4",
    };
    const saved = runTestSync(store.saveBatch([album, video], [], [], { linkEntries: false }));
    const read: (readonly string[])[] = [];
    const checked = runTestSync(
      checkDuplicateFiles(store, Effect.void, (pair) => {
        read.push(pair);
        return Effect.succeed([298_609, 238_655]);
      }),
    );
    assert.deepEqual(read, [["/Music/Wave/Jumpsuit.m4a", "/Music/Trench/01 Jumpsuit.m4a"]]);
    assert.deepEqual([checked.outcomes, checked.downloads], [[], []]);
    assert.equal(checked.albumVersions[0]?.outcome.kind, "fix");
    const left = runTestSync(store.songsByIds(saved.trackIds));
    assert.deepEqual(
      left.map((song) => [song.path, song.album]),
      [["/Music/Trench/01 Jumpsuit.m4a", "Trench"]],
    );
  } finally {
    fixture.close();
  }
});

test("a completed scan that saved nothing still prunes what other saves left, skipping only when nothing wrote since", async () => {
  const { finishScanIndex } = await import("./startupJobs.ts");
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const ariana = () =>
      runTestSync(store.listArtists)
        .filter((artist) => /Ariana|Social House/.test(artist.name))
        .map((artist) => ({
          name: artist.name,
          songs: artist.trackCount,
          image: artist.thumbPath,
        }));
    const file = (path: string, title: string, artist: string, artworkHash: string | null) =>
      scanned(path, title, { artist, album: title }, artworkHash);
    let turns = 0;
    const turn = Effect.sync(() => {
      turns++;
    });
    // A scan brings in a collaboration and completes (a changed scan prunes).
    runTestSync(
      store.saveBatch(
        [await file("/Startup/boyfriend.mp3", "boyfriend", "Ariana Grande & Social House", null)],
        [],
        [],
        { linkEntries: false },
      ),
    );
    runTestSync(finishScanIndex(store, [], turn));
    // A download lands outside any scan (saveBatch, no prune).
    runTestSync(
      store.saveBatch(
        [await file("/Startup/7 rings.mp3", "7 rings", "Ariana Grande", "cover")],
        [{ hash: "cover", path: "/covers/1.jpg", thumbPath: "/covers/1.t.jpg", palette: {} }],
        [],
        { linkEntries: false },
      ),
    );
    const roots = runTestSync(store.ensureDefaultRoot("/Startup")).map((row) => row.path);
    // The next rescan finds nothing new or gone; as on ti, its end re-files credits and images.
    turns = 0;
    runTestSync(finishScanIndex(store, [], turn));
    assert.equal(turns, 1);
    assert.deepEqual(ariana(), [
      { name: "Ariana Grande", songs: 2, image: "/covers/1.t.jpg" },
      { name: "Social House", songs: 1, image: null },
    ]);
    // Then it records the scan. Nothing else wrote since that prune: the next unchanged scan
    // has nothing to clean up.
    const recorded = traceQueries(fixture.db, () => runTestSync(store.markScanned(roots, 1)));
    assert.ok(recorded.queries.some((query) => /^\s*update/i.test(query.sql)));
    const unchanged = traceQueries(fixture.db, () => runTestSync(finishScanIndex(store, [], turn)));
    assert.equal(unchanged.result, false);
    assert.ok(unchanged.queries.every((query) => /^\s*select/i.test(query.sql)));
    assert.ok(unchanged.queries.length <= 1);
    // An update that splits credits by a new rule clears the stamp: the next start's unchanged
    // scan files the Library again and says so, once.
    fixture.db.run(sql`UPDATE credit_revision SET verified = NULL`);
    const updated = await loadLibraryStore(root, fixture.db);
    assert.equal(runTestSync(finishScanIndex(updated, [], turn)), true);
    assert.equal(runTestSync(finishScanIndex(updated, [], turn)), false);
    // A long list of vanished files yields between committed groups.
    turns = 0;
    const gonePaths = Array.from({ length: 80 }, (_, i) => "/Startup/absent-" + i);
    const savedGroups: string[][] = [];
    runTestSync(
      finishScanIndex(
        {
          ...store,
          filesGone: (paths) =>
            Effect.sync(() => {
              assert.equal(turns, savedGroups.length + 1);
              savedGroups.push([...paths]);
              return false;
            }),
        },
        gonePaths,
        turn,
      ),
    );
    assert.ok(turns > 1);
    assert.deepEqual(savedGroups.flat(), gonePaths);
    // A changed scan prunes on its own turn.
    turns = 0;
    const gone = await scanned("/Startup/gone.mp3", "Gone");
    const saved = runTestSync(store.saveBatch([gone], [], [], { linkEntries: false }));
    runTestSync(finishScanIndex(store, [gone.path], turn));
    assert.equal(turns, 1);
    assert.equal(runTestSync(store.songsByIds(saved.trackIds)).length, 0);
  } finally {
    fixture.close();
  }
});

test("a new process's first completed scan prunes even when it saved nothing, as on ti", async () => {
  const { finishScanIndex } = await import("./startupJobs.ts");
  const fixture = await createFastAgainFixture();
  try {
    const before = await loadLibraryStore(root, fixture.db);
    const save = async (title: string, artist: string) =>
      runTestSync(
        before.saveBatch([await scanned(`/Startup/${title}.mp3`, title, { artist })], [], [], {
          linkEntries: false,
        }),
      );
    await save("boyfriend", "Ariana Grande & Social House");
    runTestSync(finishScanIndex(before, [], Effect.void));
    // A download lands, then Wave stops before any scan.
    await save("7 rings", "Ariana Grande");
    // The next launch's scan finds nothing changed; its end still re-files the credits.
    const after = await loadLibraryStore(root, fixture.db);
    runTestSync(finishScanIndex(after, [], Effect.void));
    assert.deepEqual(
      runTestSync(after.listArtists)
        .filter((artist) => /Ariana|Social House/.test(artist.name))
        .map((artist) => [artist.name, artist.trackCount]),
      [
        ["Ariana Grande", 2],
        ["Social House", 1],
      ],
    );
  } finally {
    fixture.close();
  }
});

test("native scan input preparation yields before work and at its operation cap, preserving source columns", async () => {
  const { scanInputColumns } = await import("./startupJobs.ts");
  const rows = Array.from({ length: 1200 }, (_, i) => ({
    path: `/Music/${i}.mp3`,
    sizeBytes: i + 100,
    modifiedAt: i + 200,
  }));
  const turns: (() => void)[] = [];
  const turn = Effect.callback<void>((resume) => {
    turns.push(() => resume(Effect.void));
  });
  let done = false;
  const promise = runTestPromise(scanInputColumns(rows, turn)).then((result) => {
    done = true;
    return result;
  });
  assert.equal(done, false);
  let count = 0;
  while (!done && count < 20) {
    assert.equal(turns.length, 1);
    turns.shift()!();
    count++;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(done, true);
  assert.ok(count >= 3); // At most 512 inputs may advance per scheduled CPU task.
  const result = await promise;
  assert.equal(result.paths.length, 1200);
  assert.deepEqual(result.paths.slice(0, 2), ["/Music/0.mp3", "/Music/1.mp3"]);
  assert.deepEqual(result.paths.slice(-2), ["/Music/1198.mp3", "/Music/1199.mp3"]);
  assert.deepEqual(result.sizes.slice(-2), [1298, 1299]);
  assert.deepEqual(result.modified.slice(-2), [1398, 1399]);
});

test("resuming filled import downloads builds its Library matches in steps and ignores a replaced batch", async () => {
  const { readImportDownloadInput } = await import("./startupJobs.ts");
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    runTestSync(
      store.saveBatch([await scanned("/Startup/present.mp3", "Present")], [], [], {
        linkEntries: false,
      }),
    );
    const song = (title: string, videoId: string) => ({
      title,
      videoId,
      artists: ["A"],
      album: null,
      durationMs: 180000,
      artworkUrl: null,
      explicit: false,
    });
    const present = song("Present", "present"),
      absent = song("Absent", "absent");
    const made = runTestSync(
      store.createPlaylist("Download resume", [
        { source: "stream", song: present },
        { source: "stream", song: absent },
      ]),
    );
    let turns = 0;
    const ready = runTestSync(
      readImportDownloadInput(
        store,
        made.playlistId,
        Effect.sync(() => {
          turns++;
        }),
      ),
    );
    assert.ok(turns >= 5);
    assert.equal(ready?.detail.items.length, 2);
    assert.equal(ready?.inLibrary(present), true);
    assert.equal(ready?.inLibrary(absent), false);
    let current = true;
    const stopped = runTestSync(
      readImportDownloadInput(
        store,
        made.playlistId,
        Effect.sync(() => {
          current = false;
        }),
        () => current,
      ),
    );
    assert.equal(stopped, null);
  } finally {
    fixture.close();
  }
});

test("with Skip voice notes on, indexed voice notes leave the Library before a scan, and skipped files are passed over unread; off, every file is indexed as before", async () => {
  const { readScanIndex } = await import("./startupJobs.ts");
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const note = await scanned("/Startup/PTT-20260412-WA0017.opus", "PTT-20260412-WA0017");
    const song = await scanned("/Startup/Airbag.mp3", "Airbag", { artist: "Radiohead" });
    runTestSync(store.saveBatch([note, song], [], [], { linkEntries: false }));
    const paths = (files: readonly { readonly path: string }[]) => files.map((file) => file.path);

    const off = runTestSync(readScanIndex(store, ["/Startup"], Effect.void));
    assert.deepEqual(paths(off.known).toSorted(), [note.path, song.path].toSorted());
    assert.equal(off.left, 0);

    const on = runTestSync(readScanIndex(store, ["/Startup"], Effect.void, true));
    assert.equal(on.left, 1);
    assert.deepEqual(paths(on.known), [song.path]);
    assert.deepEqual([...on.indexed], [song.path]);
    assert.deepEqual([...on.skipped], [note.path]);
    // The native scan compares the skipped file too, so it isn't read while unchanged.
    assert.deepEqual(paths(on.scanKnown).toSorted(), [note.path, song.path].toSorted());
    assert.deepEqual(paths(runTestSync(store.knownFiles(["/Startup"]))), [song.path]);

    const again = runTestSync(readScanIndex(store, ["/Startup"], Effect.void, true));
    assert.equal(again.left, 0);
    assert.deepEqual([...again.skipped], [note.path]);

    // A file skipped once that a scan with the switch off indexed, music by the rule now
    // (retagged), is compared once, as the indexed file it is, and no longer skipped.
    runTestSync(store.skipFiles([{ path: song.path, sizeBytes: 1, modifiedAt: 1 }]));
    runTestSync(store.saveBatch([song], [], [], { linkEntries: false }));
    const retagged = runTestSync(readScanIndex(store, ["/Startup"], Effect.void, true));
    assert.deepEqual(paths(retagged.scanKnown).toSorted(), [note.path, song.path].toSorted());
    assert.deepEqual(paths(runTestSync(store.skippedFiles(["/Startup"]))), [note.path]);
  } finally {
    fixture.close();
  }
});

test("a scan losing two starred copies in separate turns keeps the original favorite date", async () => {
  const { finishScanIndex } = await import("./startupJobs.ts");
  const { setFavorites } = await import("@wave/client/db/playHistory");
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const first = await scanned("/Startup/first.mp3", "Copies");
    const second = await scanned("/Startup/second.mp3", "Copies");
    const { trackIds } = runTestSync(
      store.saveBatch([first, second], [], [], { linkEntries: false }),
    );
    assert.equal(trackIds.length, 2);
    setFavorites(fixture.db, [trackIds[0]!], true, 300);
    setFavorites(fixture.db, [trackIds[1]!], true, 600);
    const gone = Array.from({ length: 15 }, (_, i) => "/Startup/absent-" + i);
    runTestSync(finishScanIndex(store, [first.path, ...gone, second.path], Effect.void));
    const copies = runTestSync(store.listFavoritesWithoutFile).filter(
      (row) => row.song.song.title === "Copies",
    );
    assert.deepEqual(
      copies.map((row) => row.addedAt),
      [300],
    );
  } finally {
    fixture.close();
  }
});
