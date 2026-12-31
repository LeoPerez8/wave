import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

import type { HealthRunEnd, LibraryChange } from "@wave/core";

import type { HealthFile } from "./libraryHealth.ts";

/** A Library file with everything Fix Songs fills in, but what [over] takes away. */
const file = (id: number, over: Partial<HealthFile> = {}): HealthFile => ({
  id,
  path: `/music/${id}.mp3`,
  title: `Song ${id}`,
  artist: "Artist",
  album: "Album",
  albumId: 1,
  recordingKey: `album\u001fsong ${id}\u001f1.${id}`,
  durationMs: 200_000,
  bitrateKbps: 320,
  sizeBytes: 1000,
  hasLyrics: true,
  genre: "Rock",
  trackNumber: id,
  year: 2001,
  explicit: "clean",
  thumbPath: "/thumbs/1.jpg",
  albumless: null,
  ...over,
});

/** The edges Library health stands on, recorded: the index, the run, the Library's changes. */
interface Edges {
  files: HealthFile[];
  reads: { all: number; ids: number[][]; songRows: number[][] };
  fixed: number[][];
  scanning: boolean;
  autoFixing?: boolean;
  fixSongsRun: {
    get: () => { status: string };
    set: (state: { status: string; done?: number; total?: number }) => void;
  };
  change: (change: LibraryChange) => void;
  scanFinished: () => void;
  runEnded: (end: HealthRunEnd) => void;
  /** The run is done with the file at a path. */
  looked: (path: string, lost: string[], problems?: string[]) => void;
  /** While set, a cancelled run is winding down until it settles. */
  winding: Promise<void> | null;
  /** Files the run learned are instrumentals. */
  wordless: Set<string>;
  toasts: string[];
  marksFull: boolean;
  marks: () => ReadonlySet<string>;
  /** Marks pulled from the Wave account (another phone's). */
  pull: (marks: ReadonlySet<string>) => void;
  /** Free turns wait until `free()` runs them (they run at once otherwise). */
  deferFree: boolean;
  free: () => void;
  /**
   * Index reads answered late: each reads at once, and its answer waits for the promise (all
   * songs, songs by id, the lists' rows).
   */
  hold: { all?: Promise<void>; ids?: Promise<void>; rows?: Promise<void> };
  trashAnswer: string;
  /** While set, Android's answer to the trash request waits for it. */
  trashHeld: Promise<void> | null;
  trashed: string[][];
  merged: number[][];
  /** Groups (by index) the Library changed since the page read them: the merge leaves them. */
  changedGroups: number[];
  undone: number;
  /** The undo of a merge fails (the database refused it). */
  undoFails: boolean;
  left: number[][];
  logs: [string, string][];
  /** What the phone's settings store holds, by key: kept across restarts. */
  stored: Map<string, string | null>;
  /** Originals asked for (by video id), and the path each lands at (absent: it fails). */
  downloaded: string[];
  landsAt: Record<string, string>;
  /** The Track the index holds at a path. */
  pathIds: Record<string, number>;
  /** Tracks the Library holds with no file (missing songs). */
  missing: number[];
  deleted: string[][];
}

/** A promise held until its release: an edge that answers later. */
const held = () => {
  const gate: { open?: () => void } = {};
  const promise = new Promise<void>((resolve) => {
    gate.open = resolve;
  });
  return { promise, release: () => gate.open?.() };
};

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** Loads the real store over recorded edges; each test gets its own module. */
const load = async (files: HealthFile[], stored: Edges["stored"] = new Map()) => {
  const boundary = `data:text/javascript,${encodeURIComponent(`
    // Load ${Math.random()}: each test its own edges.
    import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
    import { makeExternalStore } from ${JSON.stringify(import.meta.resolve("@wave/client/externalStore"))};
    const changes = new Set(), scans = new Set(), ends = new Set(), looks = new Set();
    export const edges = {
      files: [],
      reads: { all: 0, ids: [], songRows: [] },
      fixed: [],
      scanning: false,
      change: (c) => { for (const l of changes) l(c); },
      scanFinished: () => { for (const l of scans) l(); },
      runEnded: (end) => { for (const l of ends) l(end); },
      looked: (path, lost, problems) => { for (const l of looks) l(path, lost, problems); },
      winding: null,
      deferFree: false,
      freeTurns: [],
      free: () => { const turns = edges.freeTurns.splice(0); for (const run of turns) run(); },
      hold: {},
      trashAnswer: "granted",
      trashHeld: null,
      trashed: [],
      merged: [],
      changedGroups: [],
      undone: 0,
      undoFails: false,
      left: [],
      logs: [],
      toasts: [],
      downloaded: [],
      landsAt: {},
      pathIds: {},
      missing: [],
      deleted: [],
    };
    export { runVideoSwap } from ${JSON.stringify(new URL("./videoSwapRun.ts", import.meta.url).href)};
    export const downloadYtSongAndWait = async (song) => {
      edges.downloaded.push(song.videoId);
      return edges.landsAt[song.videoId] ?? null;
    };
    export const deleteFilesOrFailed = (paths) => Effect.sync(() => {
      edges.deleted.push([...paths]);
      return paths.map(() => "deleted");
    });
    export const fixSongsRun = makeExternalStore({ status: "idle" });
    edges.fixSongsRun = fixSongsRun;
    export const fixSongs = async (songs) => { edges.fixed.push(songs.map((s) => s.id)); };
    edges.wordless = new Set();
    export const takeInstrumentals = () => new Set(edges.wordless);
    export const onFixSongsRunEnd = (l) => { ends.add(l); return () => ends.delete(l); };
    export const cancelledRunEnding = () => edges.winding;
    export const onSongLookedUp = (l) => { looks.add(l); return () => looks.delete(l); };
    export const onLibraryChange = (l) => { changes.add(l); return () => changes.delete(l); };
    export const onScanFinished = (l) => { scans.add(l); return () => scans.delete(l); };
    export const scanState = { get: () => ({ status: edges.scanning ? "scanning" : "idle" }) };
    const answer = (hold, read) => Effect.promise(async () => {
      const value = read();
      await edges.hold[hold];
      return value;
    });
    const store = {
      listLibraryHealthSongs: answer("all", () => { edges.reads.all++; return [...edges.files]; }),
      libraryHealthSongsWithIds: (ids) => answer("ids", () => {
        edges.reads.ids.push([...ids]);
        return edges.files.filter((f) => ids.includes(f.id));
      }),
      songsWithIds: (ids) => answer("rows", () => {
        edges.reads.songRows.push([...ids]);
        return ids.map((id) => ({ id }));
      }),
      albumsByIds: (ids) => answer("rows", () => ids.map((id) => ({ id }))),
      missingSongs: (ids) => Effect.sync(() =>
        edges.missing.filter((id) => ids === undefined || ids.includes(id)).map((id) => ({ id }))),
      lyricsTrackIdAtPath: (path) => Effect.sync(() => edges.pathIds[path] ?? null),
      duplicateCopyDetails: (ids) => answer("rows", () => ids.map((id) => ({ id, plays: 0, favorite: false, playlists: [] }))),
      mergeDuplicateGroups: (groups) => Effect.sync(() => {
        edges.merged.push(groups.map((g) => g.keep.id));
        const merged = groups.map((_, i) => i).filter((i) => !edges.changedGroups.includes(i));
        return { merged, moved: merged.map((i) => ({ from: i, starred: [], plays: [], repointed: [], removed: [] })) };
      }),
      undoDuplicateMerges: (moved) => edges.undoFails
        ? Effect.fail(new Error("database is locked"))
        : Effect.sync(() => { edges.undone += moved.length; }),
    };
    export const WaveNative = {
      trashFiles: async (paths) => {
        edges.trashed.push([...paths]);
        await edges.trashHeld;
        return edges.trashAnswer;
      },
    };
    export const leaveLibrary = (ids) => Effect.sync(() => {
      edges.left.push([...ids]);
      edges.files = edges.files.filter((f) => !ids.includes(f.id));
    });
    export const LibraryStore = Effect.succeed(store);
    export const appRuntime = { runPromise: (effect) => Effect.runPromise(effect) };
    export const whenFree = (run) => {
      if (edges.deferFree) edges.freeTurns.push(run);
      else run();
      return () => {};
    };
    let marks = new Set();
    const pulled = new Set();
    edges.toasts = [];
    edges.marksFull = false;
    edges.marks = () => marks;
    edges.pull = (next) => { marks = next; for (const l of pulled) l(); };
    export const healthMarks = {
      get: () => marks,
      set: (next) => { if (edges.marksFull) return false; marks = next; return true; },
      onPulled: (l) => { pulled.add(l); return () => pulled.delete(l); },
    };
    export const appLog = (level, _tag, message) => { edges.logs.push([level, message]); };
    export const persistedSetting = ({ key, read, write }) => ({
      get: () => read(edges.stored.get(key) ?? null),
      set: (value) => { edges.stored.set(key, write(value)); },
    });
    export const currentLocalisation = () => ({
      strings: { libraryHealth: { marksFull: "full" } },
      language: "en",
    });
    export const showToast = async (text) => { edges.toasts.push(text); };
    export const connectivityNow = () => null;
    export const autoFixing = () => edges.autoFixing === true;
    export const followPlaylistHealth = () => {};
    export const subscribeConnectivity = () => () => {};
  `)}`;
  const { edges } = (await import(boundary)) as { edges: Edges };
  edges.files = files;
  edges.stored = stored;
  const url = `${new URL("./libraryHealth.ts", import.meta.url).href}?${Math.random()}`;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === url && (specifier.startsWith("./") || specifier.startsWith("@/")))
        return { url: boundary, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });
  const health = (await import(url)) as typeof import("./libraryHealth.ts");
  hooks.deregister();
  return { edges, health };
};

const ready = (health: Awaited<ReturnType<typeof load>>["health"]) => {
  const state = health.healthCountStore.get();
  assert.equal(state.status, "ready");
  return state as Extract<typeof state, { status: "ready" }>;
};

test("counts once from startup, with its lists' rows, and a normal open reads nothing", async () => {
  const { edges, health } = await load([file(1), file(2, { hasLyrics: false }), file(3)]);
  health.followLibraryHealth();
  await settle();
  assert.equal(edges.reads.all, 1);
  const state = ready(health);
  assert.deepEqual(state.health.counts.lyrics.ids, [2]);
  assert.deepEqual([...state.rows.songs.keys()], [2]);
  // Settings › Library's row and the page open on the count in memory.
  health.ensureLibraryHealth();
  health.ensureLibraryHealth();
  await settle();
  assert.equal(edges.reads.all, 1);
});

test("waits for a scan's end, and counts on opening only after another edit", async () => {
  const { edges, health } = await load([file(1)]);
  edges.scanning = true;
  health.followLibraryHealth();
  await settle();
  assert.equal(edges.reads.all, 0, "the scan's end counts");
  edges.files = [file(1), file(2, { genre: null })];
  edges.change({ kind: "tracks", ids: [2], burst: true, scanned: true });
  edges.scanning = false;
  edges.scanFinished();
  await settle();
  assert.equal(edges.reads.all, 1);
  assert.deepEqual(ready(health).health.counts.genre.ids, [2]);
  // A tag edit outside a run: counted the next time the page opens.
  edges.files = [file(1), file(2)];
  edges.change({ kind: "tracks", ids: [2] });
  await settle();
  assert.equal(edges.reads.all, 1);
  health.ensureLibraryHealth();
  await settle();
  assert.equal(edges.reads.all, 2);
  assert.deepEqual(ready(health).health.counts.genre.ids, []);
});

test("a scan that changed nothing after the startup count counts nothing again (#2436)", async () => {
  const { edges, health } = await load([file(1), file(2, { hasLyrics: false })]);
  health.followLibraryHealth();
  await settle();
  assert.equal(edges.reads.all, 1);
  // The launch scan finds every file as it was: it announces nothing.
  edges.scanFinished();
  await settle();
  assert.equal(edges.reads.all, 1);
  // The next scan brings a song in: its end counts again.
  edges.files = [file(1), file(2, { hasLyrics: false }), file(3, { genre: null })];
  edges.change({ kind: "tracks", ids: [3], burst: true, scanned: true });
  edges.scanFinished();
  await settle();
  assert.equal(edges.reads.all, 2);
  assert.deepEqual(ready(health).health.counts.genre.ids, [3]);
  // One that removed files announces a plain tracks change: counted too.
  edges.files = [file(1)];
  edges.change({ kind: "tracks" });
  edges.scanFinished();
  await settle();
  assert.equal(edges.reads.all, 3);
  assert.deepEqual(ready(health).health.counts.lyrics.ids, []);
});

test("a scan that changed nothing while the startup count runs leaves it to that count", async () => {
  const { edges, health } = await load([file(1)]);
  const read = held();
  edges.hold.all = read.promise;
  health.followLibraryHealth();
  await settle();
  edges.scanFinished();
  read.release();
  await settle();
  assert.equal(edges.reads.all, 1);
  assert.equal(ready(health).files.length, 1);
});

test("each count writes one timing line naming what asked for it (#2436)", async () => {
  const { edges, health } = await load([file(1), file(2, { hasLyrics: false })]);
  edges.scanning = true;
  health.followLibraryHealth();
  await settle();
  edges.scanning = false;
  edges.scanFinished();
  await settle();
  const timings = edges.logs.map(([, line]) => line).filter((line) => line.startsWith("Counted"));
  assert.equal(timings.length, 1);
  assert.match(
    timings[0] ?? "",
    /^Counted 2 songs after scan in \d+ ms: index read \d+ ms, counting \d+ ms on JS, rows -?\d+ ms$/,
  );
});

test("a count says what the Library lacks when that changed, across restarts, and again after a day (#2926)", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000_000_000 });
  const stored: Edges["stored"] = new Map();
  const songs = [file(1), file(2, { hasLyrics: false }), file(3)];
  const gaps = (edges: Edges) =>
    edges.logs.map(([, line]) => line).filter((line) => line.startsWith("Remaining gaps"));
  const start = async () => {
    const { edges, health } = await load(songs, stored);
    health.followLibraryHealth();
    await settle();
    return edges;
  };
  const before =
    "Remaining gaps: cover=0, genre=0, lyrics=1, place=0, duplicates=0, videos=0; 66% in order of 3 songs";
  const after =
    "Remaining gaps: cover=0, genre=1, lyrics=1, place=0, duplicates=0, videos=0; 33% in order of 3 songs";
  const first = await start();
  assert.deepEqual(gaps(first), [before]);
  // A Fix Songs run that changed nothing repeats nothing.
  first.runEnded("done");
  await settle();
  assert.equal(first.reads.all, 2);
  assert.deepEqual(gaps(first), [before]);
  // A scan that did change something says so, once.
  first.files = songs.map((song) => (song.id === 3 ? { ...song, genre: null } : song));
  first.change({ kind: "tracks", ids: [3], burst: true, scanned: true });
  first.scanFinished();
  await settle();
  assert.deepEqual(gaps(first), [before, after]);
  songs[2] = file(3, { genre: null });
  assert.deepEqual(gaps(await start()), [], "a restart with the same gaps");
  t.mock.timers.tick(24 * 60 * 60 * 1000);
  assert.deepEqual(gaps(await start()), [after], "a day later");
});

test("counts after downloads once they've been quiet", async (t) => {
  const { edges, health } = await load([file(1)]);
  health.followLibraryHealth();
  await settle();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  edges.files = [file(1), file(2, { thumbPath: null })];
  edges.change({ kind: "tracks", ids: [2], burst: true });
  t.mock.timers.tick(2000);
  edges.change({ kind: "tracks", ids: [2], burst: true });
  t.mock.timers.tick(2999);
  await settle();
  assert.equal(edges.reads.all, 1);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(edges.reads.all, 2);
  assert.deepEqual(ready(health).health.counts.cover.ids, [2]);
});

test("Fix runs the row's songs; counts fall as they're written, and what's left wasn't found", async (t) => {
  const { edges, health } = await load([
    file(1, { hasLyrics: false }),
    file(2, { hasLyrics: false }),
    file(3, { genre: null }),
  ]);
  health.followLibraryHealth();
  await settle();
  health.fixFromHealth(["lyrics"]);
  assert.deepEqual(edges.fixed, [[1, 2]]);
  edges.fixSongsRun.set({ status: "running", done: 0, total: 2 });
  assert.equal(health.healthRunning(health.healthView.get()), true);

  t.mock.timers.enable({ apis: ["setTimeout"] });
  edges.files = [file(1), file(2, { hasLyrics: false }), file(3, { genre: null })];
  edges.change({ kind: "tracks", ids: [1] });
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(edges.reads.ids, [[1]]);
  assert.equal(edges.reads.all, 1, "only the song written is read again");
  assert.deepEqual(ready(health).health.counts.lyrics.ids, [2]);

  edges.fixSongsRun.set({ status: "idle" });
  edges.runEnded("done");
  await settle();
  assert.equal(edges.reads.all, 2);
  assert.deepEqual(health.healthView.get().run.lookedUp, { lyrics: [1, 2] });
  assert.deepEqual(health.healthView.get().run.sent, {});
});

test("a song Wave fixes on its own leaves its count without the Library being counted again", async (t) => {
  const { edges, health } = await load([
    file(1, { hasLyrics: false }),
    file(2, { hasLyrics: false }),
  ]);
  health.followLibraryHealth();
  await settle();
  edges.autoFixing = true;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  edges.files = [file(1), file(2, { hasLyrics: false })];
  edges.change({ kind: "tracks", ids: [1] });
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(edges.reads.ids, [[1]]);
  assert.equal(edges.reads.all, 1);
  assert.deepEqual(ready(health).health.counts.lyrics.ids, [2]);
});

test("a run that stopped on failures in a row says so on the row whose service didn't answer", async () => {
  const { edges, health } = await load([file(1, { genre: null }), file(2, { hasLyrics: false })]);
  health.followLibraryHealth();
  await settle();
  health.fixFromHealth(["genre", "lyrics"]);
  edges.runEnded({ unreachable: ["LRCLIB"] });
  await settle();
  // LRCLIB didn't answer: the lyrics row says so, naming it.
  assert.deepEqual(health.healthView.get().run.stopped, { problem: "lyrics", service: "LRCLIB" });
});

test("a count asked while one runs, or with one in memory, isn't repeated: what's set stays", async () => {
  const { edges, health } = await load([file(1), file(2, { hasLyrics: false })]);
  edges.deferFree = true;
  // The page opens before anything is counted, and startup follows the Library meanwhile.
  health.ensureLibraryHealth();
  await health.countLibraryHealth();
  assert.equal(edges.reads.all, 1);
  // The canvas sets a state the snapshot lacks.
  const set = { ...ready(health).health, percent: 7 };
  await health.showHealthOf(ready(health).files, set);
  edges.free();
  await settle();
  assert.equal(edges.reads.all, 1);
  assert.equal(ready(health).health.percent, 7);
});

/** Two files of one recording: the MP3 goes, the FLAC stays. */
const pair = () => [
  file(1, { sizeBytes: 9_000_000 }),
  file(2, { path: "/music/2.flac", recordingKey: file(1).recordingKey }),
];

const resolveAll = async (health: Awaited<ReturnType<typeof load>>["health"]) => {
  const groups = health.duplicateChoices(health.healthCountStore.get(), new Map());
  await health.resolveDuplicates(groups.map((group) => group.choice));
  await settle();
};

test("the share spares the copy Keep the Best keeps, not the group's first", async () => {
  // The MP3 comes first and has no cover; the FLAC stays.
  const { health } = await load([
    file(1, { thumbPath: null }),
    pair()[1]!,
    file(3, { hasLyrics: false }),
  ]);
  health.followLibraryHealth();
  await settle();
  const counted = ready(health).health;
  assert.equal(counted.total - counted.inOrder, 2);
  assert.equal(health.duplicateChoices(ready(health), new Map())[0]?.thumbPath, "/thumbs/1.jpg");
  // Leave as Is counts again from memory, with the same copies.
  health.leaveAsIs("lyrics", [3]);
  const left = ready(health).health;
  assert.equal(left.total - left.inOrder, 1);
});

test("Keep the Best merges first, then trashes the copies that go; allowed, they leave the Library", async () => {
  const { edges, health } = await load(pair());
  health.followLibraryHealth();
  await settle();
  await resolveAll(health);
  assert.deepEqual(edges.merged, [[2]]);
  assert.deepEqual(edges.trashed, [["/music/1.mp3"]]);
  assert.deepEqual(edges.left, [[1]]);
  assert.equal(edges.undone, 0);
  assert.equal(ready(health).health.duplicates.length, 0);
  assert.deepEqual(edges.toasts, ["1 duplicate resolved · 9 MB freed"]);
});

test("Android says no: the merge is undone, nothing leaves and the row keeps its count", async () => {
  const { edges, health } = await load(pair());
  edges.trashAnswer = "denied";
  health.followLibraryHealth();
  await settle();
  await resolveAll(health);
  assert.equal(edges.undone, 1);
  assert.deepEqual(edges.left, []);
  assert.equal(ready(health).health.duplicates.length, 1);
  assert.deepEqual(edges.toasts, ["No file was deleted"]);
});

test("Keep the Best asked again while one is under way does nothing, and Goes waits too", async () => {
  const { edges, health } = await load(pair());
  health.followLibraryHealth();
  await settle();
  const answer = held();
  edges.trashHeld = answer.promise;
  const groups = health.duplicateChoices(health.healthCountStore.get(), new Map());
  const first = health.resolveDuplicates(groups.map((group) => group.choice));
  await settle();
  assert.equal(health.healthView.get().resolvingDuplicates, true);
  await health.resolveDuplicates(groups.map((group) => group.choice));
  health.keepCopy(1, 1);
  assert.deepEqual(edges.merged, [[2]], "the second asks nothing");
  assert.equal(health.healthView.get().kept.size, 0);
  answer.release();
  await first;
  assert.equal(health.healthView.get().resolvingDuplicates, false);
  assert.deepEqual(edges.left, [[1]]);
});

test("Android busy with another trash request: only this merge is undone and nothing leaves", async () => {
  const { edges, health } = await load(pair());
  edges.trashAnswer = "busy";
  health.followLibraryHealth();
  await settle();
  await resolveAll(health);
  assert.equal(edges.undone, 1);
  assert.deepEqual(edges.left, []);
  assert.equal(ready(health).health.duplicates.length, 1);
  assert.deepEqual(edges.toasts, ["No file was deleted"]);
  assert.equal(health.healthView.get().resolvingDuplicates, false);
});

test("an undo that fails is logged as an error, and the count is redone to show where it is", async () => {
  const { edges, health } = await load(pair());
  edges.trashAnswer = "denied";
  edges.undoFails = true;
  health.followLibraryHealth();
  await settle();
  assert.equal(edges.reads.all, 1);
  await resolveAll(health);
  assert.deepEqual(
    edges.logs.filter(([level]) => level === "error").map(([, message]) => message),
    ["Couldn't undo the merge of duplicates: Error: database is locked"],
  );
  assert.equal(edges.reads.all, 2);
  assert.deepEqual(edges.left, []);
  assert.deepEqual(edges.toasts, ["No file was deleted"]);
});

test("a group the Library changed since the page read it isn't trashed, and the count is redone", async () => {
  const { edges, health } = await load(pair());
  edges.changedGroups = [0];
  health.followLibraryHealth();
  await settle();
  await resolveAll(health);
  assert.deepEqual(edges.trashed, []);
  assert.deepEqual(edges.left, []);
  assert.equal(edges.reads.all, 2);
  assert.deepEqual(edges.toasts, ["No file was deleted"]);
});

test("Leave as Is takes a song out of its problem from memory, and Undo brings it back", async () => {
  const { edges, health } = await load([
    file(1, { hasLyrics: false, albumId: 4 }),
    file(2, { hasLyrics: false, albumId: 4, genre: null }),
    file(3),
  ]);
  health.followLibraryHealth();
  await settle();
  const reads = JSON.stringify(edges.reads);
  health.leaveAsIs("lyrics", [2]);
  let state = ready(health);
  assert.deepEqual(state.health.counts.lyrics, { ids: [1], left: [2] });
  assert.deepEqual(state.health.counts.genre.ids, [2]);
  health.undoLeaveAsIs(2);
  state = ready(health);
  assert.deepEqual(state.health.counts.lyrics, { ids: [1, 2], left: [] });
  // Marking and undoing read nothing: the rows were read with the count.
  assert.equal(JSON.stringify(edges.reads), reads);
});

test("a mark whose problem is gone goes at the next count", async () => {
  const { edges, health } = await load([file(1, { hasLyrics: false })]);
  health.followLibraryHealth();
  await settle();
  health.leaveAsIs("lyrics", [1]);
  assert.deepEqual(ready(health).health.counts.lyrics, { ids: [], left: [1] });
  // The song got lyrics another way, then lost them: it counts again.
  edges.files = [file(1)];
  await health.countLibraryHealth();
  edges.files = [file(1, { hasLyrics: false })];
  await health.countLibraryHealth();
  assert.deepEqual(ready(health).health.counts.lyrics, { ids: [1], left: [] });
});

const lyricsMark = (id: number): string => `lyrics\u001f${file(id).recordingKey}`;

test("a mark pulled from another phone takes the song out of its count, and its Undo there brings it back", async () => {
  const { edges, health } = await load([
    file(1, { hasLyrics: false }),
    file(2, { hasLyrics: false }),
  ]);
  health.followLibraryHealth();
  await settle();
  edges.pull(new Set([lyricsMark(2)]));
  await settle();
  assert.deepEqual(ready(health).health.counts.lyrics, { ids: [1], left: [2] });
  assert.deepEqual([...ready(health).rows.songs.keys()].toSorted(), [1, 2]);
  edges.pull(new Set());
  await settle();
  assert.deepEqual(ready(health).health.counts.lyrics, { ids: [1, 2], left: [] });
});

test("a pulled mark whose problem is gone here goes, and another phone's recordings keep theirs", async () => {
  const { edges, health } = await load([file(1), file(2, { hasLyrics: false })]);
  health.followLibraryHealth();
  await settle();
  const elsewhere = `lyrics\u001fanother phone's recording`;
  edges.pull(new Set([lyricsMark(1), lyricsMark(2), elsewhere]));
  await settle();
  assert.deepEqual([...edges.marks()].toSorted(), [elsewhere, lyricsMark(2)].toSorted());
});

test("a mark the Wave account can't keep says so and changes nothing", async () => {
  const { edges, health } = await load([file(1, { hasLyrics: false })]);
  health.followLibraryHealth();
  await settle();
  edges.marksFull = true;
  health.leaveAsIs("lyrics", [1]);
  assert.deepEqual(ready(health).health.counts.lyrics, { ids: [1], left: [] });
  assert.deepEqual(edges.toasts, ["full"]);
});

test("a Leave as Is made while pulled marks are counted stays", async () => {
  const { edges, health } = await load([
    file(1, { hasLyrics: false }),
    file(2, { hasLyrics: false }),
  ]);
  health.followLibraryHealth();
  await settle();
  const rows = held();
  edges.hold.rows = rows.promise;
  edges.pull(new Set([lyricsMark(2)]));
  await settle();
  health.leaveAsIs("lyrics", [1]);
  assert.deepEqual(ready(health).health.counts.lyrics, { ids: [], left: [1, 2] });
  rows.release();
  await settle();
  assert.deepEqual(ready(health).health.counts.lyrics, { ids: [], left: [1, 2] });
});

test("a duplicate resolved while a count reads isn't brought back by it", async () => {
  const { edges, health } = await load(pair());
  health.followLibraryHealth();
  await settle();
  const rows = held();
  edges.hold.rows = rows.promise;
  const count = health.countLibraryHealth();
  await settle();
  await resolveAll(health);
  assert.deepEqual(edges.left, [[1]]);
  rows.release();
  await count;
  assert.deepEqual(
    ready(health).files.map((f) => f.id),
    [2],
  );
  assert.equal(ready(health).health.duplicates.length, 0);
  assert.equal(edges.reads.all, 3, "the count that read before the copies left goes again");
});

test("songs a run writes during a count are read again once it's done", async (t) => {
  const { edges, health } = await load([file(1, { hasLyrics: false }), file(2)]);
  health.followLibraryHealth();
  await settle();
  health.fixFromHealth(["lyrics"]);
  edges.fixSongsRun.set({ status: "running", done: 0, total: 1 });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const rows = held();
  edges.hold.rows = rows.promise;
  const count = health.countLibraryHealth();
  await settle();
  // The run writes song 1 after the count read the index.
  edges.files = [file(1), file(2)];
  edges.change({ kind: "tracks", ids: [1] });
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(edges.reads.ids, [], "not while the count is under way");
  rows.release();
  await count;
  assert.deepEqual(ready(health).health.counts.lyrics.ids, [1]);
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(edges.reads.ids, [[1]]);
  assert.deepEqual(ready(health).health.counts.lyrics.ids, []);
});

test("songs read before a count that landed are read again, not set over it", async (t) => {
  const { edges, health } = await load([file(1, { genre: null }), file(2)]);
  health.followLibraryHealth();
  await settle();
  health.fixFromHealth(["genre"]);
  edges.fixSongsRun.set({ status: "running", done: 0, total: 1 });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const ids = held();
  edges.hold.ids = ids.promise;
  edges.change({ kind: "tracks", ids: [1] });
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(edges.reads.ids, [[1]]);
  // Song 1 gets its genre, and a count reads it before the older read answers.
  edges.files = [file(1), file(2)];
  await health.countLibraryHealth();
  assert.deepEqual(ready(health).health.counts.genre.ids, []);
  ids.release();
  await settle();
  assert.deepEqual(ready(health).health.counts.genre.ids, []);
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(edges.reads.ids, [[1], [1]]);
  assert.deepEqual(ready(health).health.counts.genre.ids, []);
});

/** A Library music video whose original was found, stored as `video_originals` keeps it. */
const video = (id: number): HealthFile =>
  file(id, {
    path: `/music/video ${id}.m4a`,
    videoType: "omv",
    original: JSON.stringify({
      videoId: `audio${id}`,
      title: `Song ${id}`,
      artists: ["Artist"],
      album: "Album",
      albumId: null,
      durationMs: 180_000,
      artworkUrl: null,
      explicit: false,
    }),
  });

test("Music Videos counts the videos whose original was found, against the share", async () => {
  const { health } = await load([video(1), file(2), file(3, { videoType: "omv" })]);
  health.followLibraryHealth();
  await settle();
  const counted = ready(health).health;
  assert.deepEqual(counted.counts.videos.ids, [1]);
  assert.equal(counted.inOrder, 2);
});

test("Leave as Is keeps Music Videos' videos as worked out with the count", async () => {
  const { health } = await load([video(1), video(2), file(3, { hasLyrics: false })]);
  health.followLibraryHealth();
  await settle();
  const videos = ready(health).videos;
  health.leaveAsIs("lyrics", [3]);
  assert.equal(ready(health).videos, videos);
  assert.deepEqual([...videos.keys()], [1, 2]);
});

test("Swap for the Original downloads each original, moves the history, then trashes the videos", async () => {
  const { edges, health } = await load([video(1), video(2), file(3)]);
  edges.landsAt = { audio1: "/music/original 1.m4a", audio2: "/music/original 2.m4a" };
  edges.pathIds = { "/music/original 1.m4a": 11, "/music/original 2.m4a": 12 };
  health.followLibraryHealth();
  await settle();
  await health.swapForOriginal([1, 2]);
  await settle();
  assert.deepEqual(edges.downloaded, ["audio1", "audio2"]);
  assert.deepEqual(edges.merged, [[11], [12]]);
  assert.deepEqual(edges.trashed, [["/music/video 1.m4a", "/music/video 2.m4a"]]);
  assert.deepEqual(edges.left, [[1, 2]]);
  assert.deepEqual(edges.toasts, ["2 music videos swapped for the original"]);
  assert.equal(health.videoSwapRun.get(), null);
});

test("Android says no to the videos' trash: the history moves back and the new originals go", async () => {
  const { edges, health } = await load([video(1), video(2), file(3)]);
  edges.trashAnswer = "denied";
  // Video 2's original was in the Library already (file 3): it stays.
  edges.landsAt = { audio1: "/music/original 1.m4a", audio2: "/music/3.mp3" };
  edges.pathIds = { "/music/original 1.m4a": 11, "/music/3.mp3": 3 };
  health.followLibraryHealth();
  await settle();
  await health.swapForOriginal([1, 2]);
  await settle();
  assert.equal(edges.undone, 2);
  assert.deepEqual(edges.deleted, [["/music/original 1.m4a"]]);
  assert.deepEqual(edges.left, [[11]]);
  assert.deepEqual(ready(health).health.counts.videos.ids, [1, 2]);
  assert.deepEqual(edges.toasts, ["No music video was swapped"]);
});

test("an original that filled a missing song in was in the Library already: a refusal keeps it", async () => {
  const { edges, health } = await load([video(1), file(3)]);
  edges.trashAnswer = "denied";
  // Track 7 was a missing song (no file): the download filled it in, as the same Track.
  edges.missing = [7];
  edges.landsAt = { audio1: "/music/original 1.m4a" };
  edges.pathIds = { "/music/original 1.m4a": 7 };
  health.followLibraryHealth();
  await settle();
  await health.swapForOriginal([1]);
  await settle();
  assert.equal(edges.undone, 1);
  assert.deepEqual(edges.deleted, []);
  assert.deepEqual(edges.left, []);
  assert.deepEqual(edges.toasts, ["No music video was swapped"]);
});

test("a swap asked while one runs does nothing; Cancel lets the video in progress finish", async () => {
  const { edges, health } = await load([video(1), video(2)]);
  edges.landsAt = { audio1: "/music/original 1.m4a", audio2: "/music/original 2.m4a" };
  edges.pathIds = { "/music/original 1.m4a": 11, "/music/original 2.m4a": 12 };
  health.followLibraryHealth();
  await settle();
  const answer = held();
  edges.trashHeld = answer.promise;
  const first = health.swapForOriginal([1, 2]);
  health.cancelVideoSwap();
  await health.swapForOriginal([2]);
  answer.release();
  await first;
  assert.deepEqual(edges.downloaded, ["audio1"]);
  assert.deepEqual(edges.trashed, [["/music/video 1.m4a"]]);
  assert.deepEqual(edges.toasts, ["1 music video swapped for the original"]);
});

test("a run's instrumentals are left as is for lyrics", async () => {
  const songs = [file(1, { hasLyrics: false }), file(2, { hasLyrics: false })];
  const { edges, health } = await load(songs);
  health.followLibraryHealth();
  await settle();
  assert.deepEqual(ready(health).health.counts.lyrics.ids, [1, 2]);
  edges.wordless.add(songs[0]!.path);
  edges.runEnded("done");
  await settle();
  assert.deepEqual(ready(health).health.counts.lyrics.ids, [2]);
  assert.equal(edges.marks().size, 1);
});

test("each problem's repair counts the files the run looks up, and settles with the count after it (#3346)", async () => {
  const { edges, health } = await load([
    file(1, { hasLyrics: false }),
    file(2, { hasLyrics: false, genre: null }),
    file(3, { hasLyrics: false }),
  ]);
  health.followLibraryHealth();
  await settle();
  health.fixFromHealth(["lyrics", "genre"]);
  edges.looked("/music/2.mp3", []);
  edges.looked("/music/1.mp3", ["lyrics"]);
  assert.equal(health.healthRepairs.get().lyrics?.done, 2);
  assert.equal(health.healthRepairs.get().genre?.done, 1);
  edges.looked("/music/3.mp3", []);
  edges.files = [file(1, { hasLyrics: false }), file(2), file(3, { hasLyrics: false })];
  edges.runEnded("done");
  assert.equal(health.healthRepairs.get().lyrics?.left, null, "not counted yet");
  await settle();
  const { lyrics, genre } = health.healthRepairs.get();
  assert.deepEqual([lyrics?.left, lyrics?.failed, genre?.left], [2, 1, 0]);
  health.forgetDoneRepairs();
  assert.deepEqual(Object.keys(health.healthRepairs.get()), ["lyrics"]);
});

test("Fix tapped while an ended run is counted keeps its own run (#3346)", async () => {
  for (const end of ["cancelled", "done"] as const) {
    const { edges, health } = await load([file(1, { hasLyrics: false }), file(2, { genre: null })]);
    health.followLibraryHealth();
    await settle();
    health.fixFromHealth(["lyrics"]);
    edges.fixSongsRun.set({ status: "running", done: 0, total: 1 });
    const read = held();
    edges.hold.all = read.promise;
    edges.fixSongsRun.set({ status: "idle" });
    edges.runEnded(end);
    health.fixFromHealth(["genre"]);
    edges.fixSongsRun.set({ status: "running", done: 0, total: 1 });
    read.release();
    await settle();
    const { run } = health.healthView.get();
    assert.equal(health.healthRunning(health.healthView.get()), true, end);
    assert.deepEqual(run.sent, { genre: [2] });
    assert.deepEqual(run.lookedUp, end === "done" ? { lyrics: [1] } : {});
    assert.equal(health.healthRepairs.get().genre?.endedAt, null);
  }
});

test("Fix tapped while a cancelled run winds down waits for its end (#3346)", async () => {
  const { edges, health } = await load([file(1, { hasLyrics: false }), file(2, { genre: null })]);
  health.followLibraryHealth();
  await settle();
  health.fixFromHealth(["lyrics"]);
  const wound = held();
  edges.winding = wound.promise;
  health.fixFromHealth(["genre"]);
  edges.runEnded("cancelled");
  edges.winding = null;
  wound.release();
  await settle();
  assert.deepEqual(health.healthView.get().run.sent, { genre: [2] });
  assert.equal(health.healthRepairs.get().genre?.total, 1);
  assert.deepEqual(edges.fixed, [[1], [2]]);
});

test("an ended repair's label follows Leave as Is and songs that come in (#3346)", async () => {
  const songs = [file(1, { hasLyrics: false }), file(2, { hasLyrics: false }), file(3)];
  const { edges, health } = await load(songs);
  health.followLibraryHealth();
  await settle();
  health.fixFromHealth(["lyrics"]);
  for (const id of [1, 2]) edges.looked(`/music/${id}.mp3`, []);
  edges.runEnded("done");
  await settle();
  assert.equal(health.healthRepairs.get().lyrics?.left, 2);
  health.leaveAsIs("lyrics", [1]);
  assert.equal(health.healthRepairs.get().lyrics?.left, 1);
  edges.files = [...songs, file(4, { hasLyrics: false })];
  await health.countLibraryHealth();
  assert.equal(health.healthRepairs.get().lyrics, undefined);
});

test("songs all left as is after a run leave no label, and a failed one is offered again (#3346)", async () => {
  const { edges, health } = await load([
    file(1, { hasLyrics: false }),
    file(2, { hasLyrics: false }),
    file(3, { genre: null }),
  ]);
  health.followLibraryHealth();
  await settle();
  health.fixFromHealth(["lyrics", "genre"]);
  for (const id of [1, 2, 3]) edges.looked(`/music/${id}.mp3`, id === 3 ? ["genre"] : []);
  edges.runEnded("done");
  await settle();
  assert.deepEqual(health.healthView.get().run.lookedUp, { lyrics: [1, 2], genre: [] });
  health.leaveAsIs("lyrics", [1, 2]);
  assert.equal(health.healthRepairs.get().lyrics, undefined);
  assert.equal(health.healthRepairs.get().genre?.failed, 1);
});

test("a genre to replace asked for during a run isn't done with the song's lyrics (#3346)", async () => {
  const waiting = { hasLyrics: false, genre: "Rock", genreReplacement: "Nu Metal" };
  const { edges, health } = await load([file(1, waiting), file(2, { genre: null })]);
  health.followLibraryHealth();
  await settle();
  health.fixFromHealth(["lyrics"]);
  edges.looked("/music/1.mp3", []);
  edges.looked("/music/2.mp3", []);
  health.fixFromHealth(["genre"]);
  assert.equal(health.healthRepairs.get().genre?.done, 1);
  edges.looked("/music/1.mp3", [], ["genre"]);
  assert.equal(health.healthRepairs.get().genre?.done, 2);
});
