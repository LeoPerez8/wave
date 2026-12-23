/**
 * Home's mix inputs read only what a write changed (#1553): after a play, a
 * star, a playlist edit or a Library change, the kept read updates the part
 * the write touched and keeps the rest, and gives what a read from scratch
 * gives. A play reads rows for the song played, whatever the Library's size.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import { runTestPromise, runTestSync } from "../../lib/steppedTesting.ts";
import { BackgroundWorkName, capGentleSteps } from "../../lib/stepped.ts";
import * as Fiber from "effect/Fiber";
import type { LibraryChange, PlayEvent, YtAlbumSong, YtSong } from "@wave/core";
import { sql } from "drizzle-orm";
import { recordPlay, setFavorites } from "@wave/client/db/playHistory";
import { removePlays, restorePlays } from "@wave/client/db/playRemovals";
import {
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  removePlaylistItems,
} from "@wave/client/db/playlists";
import { deleteTracksById } from "@wave/client/db/tracks";
import { withSettlingHeld } from "@wave/client/testing";
import {
  seededFastAgainFixture,
  type FastAgainFixture,
  type FastAgainSize,
} from "@wave/client/testing/fastAgainFixture";
import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";
import { createKeptMixInputs, readMixInputs } from "../../home/mixInputs.ts";
import type { MixIndexes } from "../../home/mixKnown.ts";

// These tests count the turns work takes, on a clock too fast to end a slice: 512 steps a slice.
capGentleSteps(512);

const root = fileURLToPath(new URL("../../../../../", import.meta.url));

const online = (i: number, title = `Streamed ${i}`): YtAlbumSong => ({
  videoId: `yt-${String(i).padStart(8, "0")}`,
  title,
  artists: [`Online Artist ${i % 30}`],
  album: `Online Album ${i % 50}`,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});
const play = (trackId: string, startedAt: number): PlayEvent => ({
  trackId,
  context: null,
  startedAt,
  listenedMs: 180_000,
  durationMs: 200_000,
  endReason: "completed",
  counted: true,
  source: "phone",
});
const stream = (song: YtAlbumSong) => ({ source: "stream" as const, song });

/**
 * Streamed plays and a playlist of YT Music songs, a tenth of the Library each. The plays
 * leave their credits owed: the mix inputs read the history and the totals the triggers
 * keep, and each write would credit some of the fixture's owed songs (5 s at 12,000).
 */
const addStreamed = (fixture: FastAgainFixture) => {
  const extra = fixture.size / 10;
  const songs = Array.from({ length: extra }, (_, i) => online(i));
  withSettlingHeld(fixture.db, () =>
    songs.forEach((song, i) =>
      recordPlay(fixture.db, play(`yt:${song.videoId}`, fixture.now - 1000 * (i + 1)), false, song),
    ),
  );
  const { playlistId } = createPlaylist(
    fixture.db,
    "Streamed playlist",
    songs.map(stream),
    fixture.now,
  );
  return { songs, playlistId };
};

/** A copy of the [size] fixture with `addStreamed`'s songs and playlist, seeded once per process. */
const seeded = (size: FastAgainSize = 1000) => seededFastAgainFixture(size, addStreamed);

/** [store], counting each read it is asked for by name and the rows it gave. */
const counting = <S extends object>(store: S) => {
  const reads: string[] = [];
  let rows = 0;
  const counted = (key: PropertyKey, value: unknown) =>
    Effect.isEffect(value)
      ? Effect.tap(value, (result) =>
          Effect.sync(() => {
            reads.push(String(key));
            rows += Array.isArray(result) ? result.length : 1;
          }),
        )
      : value;
  const proxy = new Proxy(store, {
    get(target, key) {
      const value = Reflect.get(target, key);
      return typeof value === "function"
        ? (...args: unknown[]) => counted(key, value.apply(target, args))
        : counted(key, value);
    },
  });
  return {
    store: proxy,
    take: () => {
      const taken = { reads: [...reads], rows };
      reads.length = 0;
      rows = 0;
      return taken;
    },
  };
};

/** What two reads give the same: their indexes, and what their known songs say of [probes]. */
const sameIndexes = (
  kept: MixIndexes,
  scratch: MixIndexes,
  probes: readonly YtSong[],
  at: string,
) => {
  assert.deepEqual(kept.songs, scratch.songs, `${at}: songs`);
  assert.deepEqual(kept.artists, scratch.artists, `${at}: artists`);
  assert.deepEqual(kept.plays, scratch.plays, `${at}: plays`);
  assert.deepEqual(kept.topArtists, scratch.topArtists, `${at}: top artists`);
  assert.deepEqual(kept.known.nonD, scratch.known.nonD, `${at}: non-D songs`);
  assert.deepEqual(
    probes.map((song) => [kept.known.known(song), kept.known.inLibrary(song)?.id ?? null]),
    probes.map((song) => [scratch.known.known(song), scratch.known.inLibrary(song)?.id ?? null]),
    `${at}: known songs`,
  );
};

test("after each write, the kept mix inputs equal a read from scratch", async () => {
  const fixture = await seeded();
  try {
    const { songs, playlistId } = fixture.seeded;
    const store = await loadLibraryStore(root, fixture.db);
    const kept = createKeptMixInputs();
    const now = fixture.now;
    const titles = fixture.db
      .all<{ id: number; title: string }>(sql`SELECT id, title FROM tracks ORDER BY id LIMIT 40`)
      .map((row) => row.title);
    const probes: YtSong[] = [
      ...titles.map((title, i) => ({ ...online(2_000_000 + i, title), artists: ["Nobody"] })),
      ...songs.slice(0, 40),
      ...Array.from({ length: 40 }, (_, i) => online(5_000 + i)),
    ];
    const check = (at: string) =>
      sameIndexes(
        runTestSync(kept.read(store, Effect.void, now)),
        runTestSync(readMixInputs(store, Effect.void, now)),
        probes,
        at,
      );
    check("first read");
    const write = (change: LibraryChange, run: () => void, at: string) => {
      run();
      kept.change(change);
      check(at);
    };
    const [first, second, third] = fixture.songIds;
    write(
      { kind: "plays", ids: [first!], burst: true },
      () => recordPlay(fixture.db, play(String(first), now - 10)),
      "a Library song's play",
    );
    write(
      { kind: "plays", ids: [second!], burst: true },
      () => {
        recordPlay(fixture.db, play(String(second), now - 20));
        recordPlay(fixture.db, play(String(second), now - 5), true);
      },
      "two plays of a song never played",
    );
    const fresh = online(9_000);
    write(
      { kind: "plays", streamedOnly: true, burst: true },
      () => recordPlay(fixture.db, play(`yt:${fresh.videoId}`, now - 3), false, fresh),
      "a streamed song's play",
    );
    write(
      { kind: "plays", streamedOnly: true, burst: true },
      () => recordPlay(fixture.db, play(`yt:${songs[5]!.videoId}`, now - 2), false, songs[5]),
      "a streamed song played again",
    );
    write(
      { kind: "favorites", ids: [third!] },
      () => setFavorites(fixture.db, [third!], true, now),
      "a star",
    );
    write(
      { kind: "playlists", ids: [playlistId] },
      () =>
        addToPlaylist(fixture.db, playlistId, [stream(online(7_000)), stream(online(5_001))], now),
      "songs added to a playlist",
    );
    let other = 0;
    write({ kind: "playlists", ids: [] }, () => void 0, "an edit naming no entry");
    {
      const created = createPlaylist(
        fixture.db,
        "Another",
        [stream(online(5_002)), stream(songs[3]!)],
        now,
      );
      other = created.playlistId;
      kept.change({ kind: "playlists", ids: [other] });
      check("a new playlist");
    }
    write(
      { kind: "playlists", ids: [playlistId] },
      () => {
        const items = fixture.db
          .all<{ id: number }>(
            sql`SELECT id FROM playlist_items WHERE playlist_id = ${playlistId} ORDER BY id LIMIT 5`,
          )
          .map((row) => row.id);
        removePlaylistItems(fixture.db, playlistId, items, now);
      },
      "entries removed from a playlist",
    );
    write(
      { kind: "playlists", ids: [other] },
      () => deletePlaylist(fixture.db, other, now),
      "a deleted playlist",
    );
    write(
      { kind: "tracks", ids: [first!] },
      () => deleteTracksById(fixture.db, [first!]),
      "a deleted song",
    );
    write(
      { kind: "plays", ids: [second!], burst: true },
      () => recordPlay(fixture.db, play(String(second), now - 1)),
      "a play after a Library change",
    );
    write(
      { kind: "plays", streamedOnly: true, burst: true },
      () => recordPlay(fixture.db, play(`yt:${songs[6]!.videoId}`, now - 1), false, songs[6]),
      "a streamed play after a Library change",
    );
    write({ kind: "plays" }, () => void 0, "plays synced");
    // The only play of a streamed song, and every play of a Library song.
    const removed = fixture.db
      .all<{ id: number }>(
        sql`SELECT id FROM play_events WHERE video_id = ${fresh.videoId} OR track_id = ${second}`,
      )
      .map((row) => row.id);
    assert.ok(removed.length >= 4);
    write({ kind: "plays" }, () => removePlays(fixture.db, removed, now), "plays removed");
    assert.equal(runTestSync(kept.read(store, Effect.void, now)).known.known(fresh), false);
    write({ kind: "plays" }, () => restorePlays(fixture.db, removed, now), "plays brought back");
    assert.equal(runTestSync(kept.read(store, Effect.void, now)).known.known(fresh), true);
  } finally {
    fixture.close();
  }
});

test("after a Library change, the kept read takes the song list read since, as from scratch", async () => {
  const fixture = await seeded();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const kept = createKeptMixInputs();
    const now = fixture.now;
    runTestSync(kept.read(store, Effect.void, now));
    const [first, second] = fixture.songIds;
    deleteTracksById(fixture.db, [first!]);
    kept.change({ kind: "tracks", ids: [first!] });
    const scratch = runTestSync(readMixInputs(store, Effect.void, now));
    // The Library's song list, read after the change and with nothing written since.
    const list = runTestSync(store.listSongs);
    const read = runTestSync(kept.read(store, Effect.void, now));
    assert.deepEqual(read.songs, scratch.songs);
    assert.deepEqual(read.plays, scratch.plays);
    assert.deepEqual(read.topArtists, scratch.topArtists);
    const listed = new Set(list);
    assert.ok(
      read.songs.filter((song) => listed.has(song)).length > read.songs.length / 2,
      "the list's songs taken as they are",
    );
    // A write after the list: the songs are read again.
    recordPlay(fixture.db, play(String(second), now - 10));
    deleteTracksById(fixture.db, [second!]);
    kept.change({ kind: "tracks", ids: [second!] });
    const after = runTestSync(kept.read(store, Effect.void, now));
    assert.ok(!after.songs.some((song) => listed.has(song)), "a stale list isn't taken");
    assert.deepEqual(after.songs, runTestSync(readMixInputs(store, Effect.void, now)).songs);
  } finally {
    fixture.close();
  }
});

test("a read that doesn't end keeps what it was to read for the next one", async () => {
  const fixture = await seeded();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const kept = createKeptMixInputs();
    const now = fixture.now;
    runTestSync(kept.read(store, Effect.void, now));
    const [first] = fixture.songIds;
    recordPlay(fixture.db, play(String(first), now - 10));
    kept.change({ kind: "plays", ids: [first!], burst: true });
    // The store's read fails (its error type is the store's own).
    const gone = Effect.fail(new Error("gone")) as unknown as ReturnType<
      typeof store.mixPlayTotalsOf
    >;
    const failing = { ...store, mixPlayTotalsOf: () => gone };
    assert.throws(() => runTestSync(kept.read(failing, Effect.void, now)));
    const scratch = runTestSync(readMixInputs(store, Effect.void, now));
    assert.deepEqual(runTestSync(kept.read(store, Effect.void, now)).plays, scratch.plays);
  } finally {
    fixture.close();
  }
});

const afterPlay = async (size: FastAgainSize) => {
  const fixture = await seeded(size);
  try {
    const { store, take } = counting(await loadLibraryStore(root, fixture.db));
    const kept = createKeptMixInputs();
    runTestSync(kept.read(store, Effect.void, fixture.now));
    const scratch = take();
    const [first] = fixture.songIds;
    recordPlay(fixture.db, play(String(first), fixture.now - 10));
    kept.change({ kind: "plays", ids: [first!], burst: true });
    runTestSync(kept.read(store, Effect.void, fixture.now));
    const played = take();
    setFavorites(fixture.db, [first!], true, fixture.now);
    kept.change({ kind: "favorites", ids: [first!] });
    runTestSync(kept.read(store, Effect.void, fixture.now));
    return { scratch, played, starred: take() };
  } finally {
    fixture.close();
  }
};

test("a play reads rows for the song played, a star none, whatever the Library's size", async () => {
  const small = await afterPlay(1000);
  const large = await afterPlay(12000);
  console.log(
    `Home mix inputs: from scratch ${small.scratch.rows} rows at 1,000 songs, ` +
      `${large.scratch.rows} at 12,000; after a play ${small.played.rows} and ` +
      `${large.played.rows} (${large.played.reads.join(", ")})`,
  );
  assert.deepEqual(large.played, small.played);
  assert.ok(small.played.rows <= 4, `${small.played.rows} rows after a play`);
  for (const name of [
    "mixSongsInOrder",
    "mixArtistsInOrder",
    "mixPlaylisted",
    "mixPlaylistedRowsOf",
    "mixPlayTotals",
  ])
    assert.ok(!large.played.reads.includes(name), `a play reads ${name}`);
  assert.deepEqual(large.starred, { reads: [], rows: 0 });
});

test("a read under way that is cancelled still gives its writes to the read after it", async () => {
  const fixture = await seeded();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const kept = createKeptMixInputs();
    const now = fixture.now;
    runTestSync(kept.read(store, Effect.void, now));
    const [first] = fixture.songIds;
    recordPlay(fixture.db, play(String(first), now - 10));
    kept.change({ kind: "plays", ids: [first!], burst: true });
    // A store read the cancel can't stop: the read exits only once it ends.
    let open = (): void => undefined;
    const gate = new Promise<void>((resolve) => (open = resolve));
    let waiting = (): void => undefined;
    const reached = new Promise<void>((resolve) => (waiting = resolve));
    const gated = {
      ...store,
      mixPlayTotalsOf: (at: number, ids: readonly number[]) =>
        Effect.uninterruptible(
          Effect.andThen(
            Effect.promise(() => {
              waiting();
              return gate;
            }),
            store.mixPlayTotalsOf(at, ids),
          ),
        ),
    };
    const cancelled = Effect.runFork(
      kept.read(gated, Effect.void, now).pipe(Effect.provideService(BackgroundWorkName, "test")),
    );
    await reached;
    Effect.runFork(Fiber.interrupt(cancelled));
    const next = runTestPromise(kept.read(store, Effect.void, now));
    open();
    const scratch = runTestSync(readMixInputs(store, Effect.void, now));
    assert.deepEqual((await next).plays, scratch.plays);
  } finally {
    fixture.close();
  }
});

/** [row], counting each field read of it in [touches]. */
const touched = <T extends object>(row: T, touches: { count: number }): T =>
  new Proxy(row, {
    get(target, key) {
      touches.count++;
      return Reflect.get(target, key);
    },
  });

test("a kept read does its work on many rows in steps, a turn between them", async () => {
  const fixture = await seeded();
  try {
    const { playlistId } = fixture.seeded;
    const store = await loadLibraryStore(root, fixture.db);
    const now = fixture.now;
    const touches = { count: 0 };
    let most = 0;
    const between = Effect.sync(() => {
      most = Math.max(most, touches.count);
      touches.count = 0;
    });
    // Many more rows than a step of work touches, after the real ones.
    const MANY = 20_000;
    const padded = <T extends object>(rows: readonly T[], extra: (i: number) => T): T[] => [
      ...rows,
      ...Array.from({ length: MANY }, (_, i) => touched(extra(i), touches)),
    ];
    const large = {
      ...store,
      mixPlaylistedRowsOf: (ids: readonly number[] | null) =>
        ids === null
          ? Effect.map(store.mixPlaylistedRowsOf(null), (rows) =>
              padded(rows, (i) => ({
                id: 50_000_000 + i,
                playlistId: 50_000_000,
                entry: { song: stream(online(3_000_000 + i)), addedAt: now - i },
              })),
            )
          : store.mixPlaylistedRowsOf(ids),
      mixPlayTotals: (at: number) =>
        Effect.map(store.mixPlayTotals(at), (rows) =>
          padded(rows, (i) => ({
            trackId: 50_000_000 + i,
            countedPlays: 1,
            listenedMs: 1,
            latestPlayAt: now - i,
          })),
        ),
      mixCredits: Effect.map(store.mixCredits, (rows) =>
        padded(rows, (i) => ({ id: 50_000_000 + i, credits: "[]" })),
      ),
    };
    const kept = createKeptMixInputs();
    runTestSync(kept.read(large, between, now));
    const [first] = fixture.songIds;
    most = 0;
    recordPlay(fixture.db, play(String(first), now - 10));
    kept.change({ kind: "plays", ids: [first!], burst: true });
    runTestSync(kept.read(large, between, now));
    const afterPlay = most;
    most = 0;
    addToPlaylist(fixture.db, playlistId, [stream(online(7_000))], now);
    kept.change({ kind: "playlists", ids: [playlistId] });
    runTestSync(kept.read(large, between, now));
    const afterEdit = most;
    // A step touches a row a few times; a turn comes every 512 steps at most.
    assert.ok(afterPlay < 5_000, `${afterPlay} row reads between two turns after a play`);
    assert.ok(afterEdit < 5_000, `${afterEdit} row reads between two turns after an edit`);
  } finally {
    fixture.close();
  }
});
