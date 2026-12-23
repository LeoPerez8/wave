/** #2701: an edit counts the playlists it changed, and nothing is counted until something asks. */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, beforeEach, mock, test } from "node:test";

import { finishSteps, type LibraryChange, type YtAlbumSong } from "@wave/core";
import {
  markEntriesVideoGone,
  playlistHealthSteps,
  selectPlaylistCountMarks,
  selectPlaylistHealthRows,
  selectPlaylistsHolding,
} from "@wave/client/db/playlistHealth";
import {
  appendPlaylistSongs,
  createPlaylist,
  deletePlaylist,
  renamePlaylist,
} from "@wave/client/db/playlists";
import { addTrack, closeTestDatabase, openTestDatabase } from "@wave/client/testing";
import * as Effect from "effect/Effect";
import { sql } from "drizzle-orm";

type Db = Awaited<ReturnType<typeof openTestDatabase>>;

const streamed = (videoId: string) => ({
  source: "stream" as const,
  song: {
    videoId,
    title: `Song ${videoId}`,
    artists: ["Radiohead"],
    album: null,
    albumId: null,
    durationMs: 180_000,
    artworkUrl: null,
    explicit: false,
  } satisfies YtAlbumSong,
});

interface Edges {
  readonly store: object;
  readonly change: (change: LibraryChange) => void;
  readonly gone: { get: () => ReadonlySet<string> };
  /** What taking entries out of their playlist comes to. */
  remove: () => Promise<void>;
}

let db: Db;
/** The playlists each count read, and whether it read their marked entries alone. */
let counts: { ids: number[]; marked: boolean }[];
/** While set, a count's answer waits for it. */
let hold: Promise<void> | null;
let failing: boolean;

beforeEach(async () => {
  db = await openTestDatabase();
  counts = [];
  hold = null;
  failing = false;
  mock.timers.enable({ apis: ["setTimeout"] });
});
afterEach(() => {
  mock.timers.reset();
  closeTestDatabase(db);
});

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** The real module over a real database, with its other edges recorded; each test its own. */
const load = async () => {
  const store = {
    playlistCountMarks: Effect.sync(() => selectPlaylistCountMarks(db)),
    playlistsHolding: (ids: readonly number[] | null) =>
      Effect.sync(() => selectPlaylistsHolding(db, ids)),
    countPlaylists: (ids: readonly number[], options?: { readonly marked?: boolean }) =>
      Effect.promise(async () => {
        counts.push({ ids: [...ids], marked: options?.marked === true });
        if (failing) throw new Error("database is locked");
        const parts = finishSteps(playlistHealthSteps(selectPlaylistHealthRows(db, ids, options)));
        await hold;
        return parts;
      }),
  };
  const key = `playlistHealth${Math.random()}`;
  (globalThis as Record<string, unknown>)[key] = store;
  const boundary = `data:text/javascript,${encodeURIComponent(`
    import { makeExternalStore } from ${JSON.stringify(import.meta.resolve("@wave/client/externalStore"))};
    import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
    import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
    export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });
    const changes = new Set();
    const none = () => {};
    export const goneVideoIds = makeExternalStore(new Set());
    export const edges = { change: (c) => { for (const l of changes) l(c); }, gone: goneVideoIds,
      remove: async () => {} };
    export const removePlaylistItems = () => edges.remove(), removeEntriesQuietly = removePlaylistItems;
    export const LibraryStore = { use: (f) => f(globalThis[${JSON.stringify(key)}]) };
    export const appRuntime = { runPromise: (effect) => Effect.runPromise(effect) };
    export const onLibraryChange = (l) => { changes.add(l); return () => changes.delete(l); };
    export const whenFree = (run) => { run(); return none; };
    export const journal = makeExternalStore([]);
    export const answerVideos = none, videoGone = none, appLog = none, showError = none,
      showToast = none, ytMusicEnabled = none,
      searchRecordingInTurn = none, knownLibraryFinder = none, runYtPlaylistDownloadAction = none,
      playlistOpened = none, playlistQuery = none, playlistsChanged = none,
      libraryQueryResult = none;
  `)}`;
  const { edges } = (await import(boundary)) as { edges: Edges };
  const url = `${new URL("./playlistHealth.ts", import.meta.url).href}?${key}`;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === url && (specifier.startsWith("./") || specifier.startsWith("@/")))
        return { url: boundary, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });
  const health = (await import(url)) as typeof import("./playlistHealth.ts");
  hooks.deregister();
  /** The Library says it changed, and stays quiet long enough to be counted. */
  const change = async (...changed: LibraryChange[]) => {
    for (const one of changed) edges.change(one);
    mock.timers.tick(2_000);
    await settle();
  };
  return { edges, health, change };
};

type Health = Awaited<ReturnType<typeof load>>["health"];

const ready = (health: Health) => {
  const state = health.playlistHealthStore.get();
  assert.equal(state.status, "ready");
  return state as Extract<typeof state, { status: "ready" }>;
};

/** What the section holds is what counting every playlist again gives. */
const holdsTheWholeCount = async (health: Health) => {
  const { items, health: counted, onlineOnly } = ready(health);
  const fresh = await load();
  await fresh.health.countPlaylistHealth();
  const every = ready(fresh.health);
  assert.deepEqual(
    { items, counted, onlineOnly },
    {
      items: every.items,
      counted: every.health,
      onlineOnly: every.onlineOnly,
    },
  );
};

/** Three playlists of streamed songs, the second one also holding [trackId]. */
const threePlaylists = (trackId: number) =>
  [
    createPlaylist(db, "One", [streamed("a"), streamed("b")], 1),
    createPlaylist(db, "Two", [streamed("c"), { source: "library", trackId }], 1),
    createPlaylist(db, "Three", [streamed("d")], 1),
  ].map(({ playlistId }) => playlistId) as [number, number, number];

test("until the counts are needed, only the videos marked gone are read, and stay complete", async () => {
  const [one, , three] = threePlaylists(addTrack(db, { title: "Aerials" }));
  markEntriesVideoGone(db, "a", 5);
  const { edges, health, change } = await load();
  health.followPlaylistHealth();
  await settle();
  assert.equal(health.playlistHealthStore.get().status, "counting");
  assert.deepEqual([...edges.gone.get()], ["a"]);

  // Another phone's mark comes with a sync, which names no playlist.
  markEntriesVideoGone(db, "d", 6);
  counts = [];
  await change({ kind: "playlists" });
  assert.deepEqual(counts, [{ ids: [three], marked: true }]);
  assert.deepEqual([...edges.gone.get()].sort(), ["a", "d"]);

  deletePlaylist(db, one, 7);
  await change({ kind: "playlists" });
  assert.deepEqual([...edges.gone.get()], ["d"]);

  // The page's count keeps the same videos.
  health.ensurePlaylistHealth();
  await settle();
  assert.deepEqual([...edges.gone.get()], ["d"]);
  assert.equal(ready(health).health.ids.unavailable.length, 1);
});

test("once counted, an edit counts only the playlists it changed", async () => {
  const [one, two, three] = threePlaylists(addTrack(db, { title: "Aerials" }));
  const { health, change } = await load();
  health.ensurePlaylistHealth();
  await settle();
  assert.deepEqual(counts.at(-1), { ids: [one, two, three], marked: false });

  counts = [];
  appendPlaylistSongs(db, one, [streamed("e")], 2);
  await change({ kind: "playlists", ids: [one] });
  assert.deepEqual(counts, [{ ids: [one], marked: false }]);
  await holdsTheWholeCount(health);

  // Edits that name no playlist: a rename, a delete and a new playlist together.
  renamePlaylist(db, two, "Second", 3);
  deletePlaylist(db, three, 3);
  const four = createPlaylist(db, "Four", [streamed("f")], 3).playlistId;
  counts = [];
  await change({ kind: "playlists" });
  assert.deepEqual(counts, [{ ids: [two, four], marked: false }]);
  await holdsTheWholeCount(health);

  // Opening again reads nothing.
  counts = [];
  health.ensurePlaylistHealth();
  await settle();
  assert.deepEqual(counts, []);
});

test("a Library change reaches the playlists that hold the song", async () => {
  const track = addTrack(db, { title: "Aerials" });
  const other = addTrack(db, { title: "Toxicity" });
  const [, two] = threePlaylists(track);
  const { health, change } = await load();
  health.ensurePlaylistHealth();
  await settle();
  const title = () => ready(health).items.find((item) => item.kind === "library")?.title;
  assert.equal(title(), "Aerials");

  for (const [name, edit] of [
    ["Edited", { kind: "tracks", ids: [track] }],
    ["Scanned", { kind: "tracks", ids: [track], burst: true, scanned: true }],
    ["Synced", { kind: "tracks" }],
  ] as const) {
    db.run(sql`UPDATE tracks SET title = ${name} WHERE id = ${track}`);
    counts = [];
    await change(edit);
    assert.deepEqual(counts, [{ ids: [two], marked: false }], name);
    assert.equal(title(), name);
  }

  counts = [];
  await change({ kind: "tracks", ids: [other] });
  assert.deepEqual(
    counts.flatMap((count) => count.ids),
    [],
  );
});

test("counts asked for while the marked videos are read start over with every playlist", async () => {
  const ids = threePlaylists(addTrack(db, { title: "Aerials" }));
  const { health } = await load();
  let release = () => {};
  hold = new Promise((resolve) => (release = resolve));
  health.followPlaylistHealth();
  await settle();
  health.ensurePlaylistHealth();
  release();
  await settle();
  assert.deepEqual(counts.at(-1), { ids, marked: false });
  assert.equal(ready(health).items.length, 5);
});

test("a count that failed is made again with the same songs", async () => {
  const track = addTrack(db, { title: "Aerials" });
  const [, two] = threePlaylists(track);
  const { health, change } = await load();
  health.ensurePlaylistHealth();
  await settle();
  db.run(sql`UPDATE tracks SET title = 'Edited' WHERE id = ${track}`);
  failing = true;
  await change({ kind: "tracks", ids: [track] });
  failing = false;
  counts = [];
  health.ensurePlaylistHealth();
  await settle();
  assert.deepEqual(counts, [{ ids: [two], marked: false }]);
  assert.ok(ready(health).items.some((item) => item.title === "Edited"));
});

test("Remove takes the entry out of its playlist's count at once", async () => {
  const [one] = threePlaylists(addTrack(db, { title: "Aerials" }));
  const { health } = await load();
  await health.countPlaylistHealth();
  const before = ready(health);
  const gone = before.items.find((item) => item.playlistId === one)!;
  health.removeEntry(gone.id);
  const after = ready(health);
  assert.equal(after.byId.get(gone.id), undefined);
  assert.equal(after.health.entries, before.health.entries - 1);
  assert.equal(after.health.ids.onlineOnly.includes(gone.id), false);
});

test("a Remove or a Keep One that fails puts its entries back in the count", async () => {
  const [one, two] = threePlaylists(addTrack(db, { title: "Aerials" }));
  // Two entries of one song, as a sync can leave them: what Keep One takes the second of.
  appendPlaylistSongs(db, two, [streamed("e")], 2);
  db.run(sql`UPDATE playlist_items SET yt_song = replace(yt_song, '"e"', '"c"')
    WHERE playlist_id = ${two} AND yt_song LIKE '%Song e%'`);
  const { edges, health } = await load();
  await health.countPlaylistHealth();
  const before = ready(health);
  assert.equal(before.health.repeated.length, 1);
  edges.remove = async () => {
    throw new Error("database is locked");
  };
  const actions = [
    [one, () => health.removeEntry(before.items.find((item) => item.playlistId === one)!.id)],
    [two, () => health.keepOne(before.health.repeated)],
  ] as const;
  for (const [playlistId, act] of actions) {
    counts = [];
    act();
    assert.equal(ready(health).items.length, before.items.length - 1);
    await settle();
    assert.deepEqual(ready(health).items, before.items);
    assert.deepEqual(ready(health).health, before.health);
    assert.deepEqual(counts, [{ ids: [playlistId], marked: false }]);
  }
});
