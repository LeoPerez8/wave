import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import * as Effect from "effect/Effect";

import { snapshotSongVideoId, type YtAlbumSong, type YtSongSearch } from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const HARNESS = "__snapshotSongsTest";
const harness = {
  /** What YouTube Music answers each search, and what each search asked. */
  answer: { ok: true, songs: [] } as YtSongSearch<YtAlbumSong>,
  searches: [] as { asker: string; title: string; artists: readonly string[] }[],
  links: [] as [number, string][],
  plays: [] as { entries: unknown[]; start: number | undefined; context: unknown }[],
  toasts: [] as string[],
  changes: [] as unknown[],
  store: {
    linkSongVideo: (songId: number, videoId: string) =>
      Effect.sync(() => {
        harness.links.push([songId, videoId]);
        return songId;
      }),
  },
};
Object.assign(globalThis, { [HARNESS]: harness });

const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));
const shared = `globalThis.${HARNESS}`;
const [{ playRankedSongs, isSnapshotSong }] = await loadWithStubs<
  [typeof import("./snapshotSongs.ts")]
>([import.meta.resolve("./snapshotSongs.ts")], {
  "@/library/LibraryStore": stubModule(
    `import * as Effect from ${effect};
     export const LibraryStore = { use: (f) => f(${shared}.store) };`,
  ),
  "@/library/runtime": stubModule(
    `import * as Effect from ${effect};
     export const appRuntime = { runPromise: (work) => Effect.runPromise(work) };`,
  ),
  "@/library/libraryChanges": stubModule(
    `export const publishLibraryChange = (change) => { ${shared}.changes.push(change); };`,
  ),
  "@/localisation/localisation": stubModule(
    `import { catalogueOf } from ${core};
     export const currentLocalisation = () => ({ language: "pt-BR", strings: catalogueOf("pt-BR") });`,
  ),
  "@/overlay/toast": stubModule(
    `export const showToast = async (text) => { ${shared}.toasts.push(text); };`,
  ),
  "@/ytmusic/askYtMusic": stubModule(
    `export const searchRecordingInTurn = async (asker, song) => {
       ${shared}.searches.push({ asker, title: song.title, artists: song.artists });
       return ${shared}.answer;
     };`,
  ),
  "./actions": stubModule(
    `export const playPlaylist = async (entries, start, context) => {
       ${shared}.plays.push({ entries, start, context });
       return null;
     };`,
  ),
});

const yt = (videoId: string, title: string): YtAlbumSong => ({
  videoId,
  title,
  artists: ["Paper Kites"],
  album: "Paper Moon",
  durationMs: 181_000,
  artworkUrl: null,
  explicit: false,
  albumId: null,
});

/** A song with no file and no video, as a ranking lists it. */
const snapshot = (songId: number, title: string) => ({
  source: "stream" as const,
  song: { ...yt(snapshotSongVideoId(songId), title), artworkUrl: "file:///covers/a.jpg" },
});
const streamed = { source: "stream" as const, song: yt("vid-bus", "Night Bus") };
const context = { kind: "stats", id: "all" } as const;

beforeEach(() => {
  harness.answer = { ok: true, songs: [] };
  harness.searches = [];
  harness.links = [];
  harness.plays = [];
  harness.toasts = [];
  harness.changes = [];
});

test("a snapshot song tapped plays after one search, its video stored, and the next tap searches nothing", async () => {
  const rows = [streamed, snapshot(4, "Low Tide"), snapshot(5, "Paper Moon")];
  const match = yt("vid-low", "Low Tide");
  harness.answer = { ok: true, songs: [yt("vid-live", "Low Tide (Live)"), match] };

  await playRankedSongs(rows, 1, context);

  assert.deepEqual(harness.searches, [
    { asker: "playing", title: "Low Tide", artists: ["Paper Kites"] },
  ]);
  assert.deepEqual(harness.links, [[4, "vid-low"]]);
  assert.deepEqual(harness.changes, [{ kind: "plays" }]);
  // The other snapshot song, not found yet, is left out.
  assert.deepEqual(harness.plays, [
    { entries: [streamed, { source: "stream", song: match }], start: 1, context },
  ]);
  assert.deepEqual(harness.toasts, []);

  await playRankedSongs(rows, 1, context);
  await playRankedSongs(rows, 0, context);
  assert.equal(harness.searches.length, 1);
  assert.equal(harness.links.length, 1);
  assert.deepEqual(
    harness.plays.slice(1).map(({ start }) => start),
    [1, 0],
  );
});

test("no match says so in the app's language and plays nothing", async () => {
  harness.answer = { ok: true, songs: [yt("vid-live", "Night Drive (Live)")] };

  await playRankedSongs([streamed, snapshot(6, "Night Drive")], 1, context);

  assert.deepEqual(harness.toasts, ["O Wave não encontrou “Night Drive” no YouTube Music."]);
  assert.deepEqual(harness.plays, []);
  assert.deepEqual(harness.links, []);
});

test("a failed search plays nothing and stores nothing, so the next tap searches again", async () => {
  harness.answer = { ok: false, reason: "offline" };
  await playRankedSongs([snapshot(7, "Tide")], 0, context);
  await playRankedSongs([snapshot(7, "Tide")], 0, context);

  assert.equal(harness.searches.length, 2);
  assert.deepEqual(harness.toasts, ["Você está offline", "Você está offline"]);
  assert.deepEqual(harness.plays, []);
});

test("another song tapped plays the ranking without the snapshot songs, searching nothing", async () => {
  const library = { source: "library" as const, track: { id: 3 } as never };
  await playRankedSongs([snapshot(8, "Gone"), library, streamed], 2, context);

  assert.deepEqual(harness.searches, []);
  assert.deepEqual(harness.plays, [{ entries: [library, streamed], start: 1, context }]);
  assert.equal(isSnapshotSong(snapshot(8, "Gone")), true);
  assert.equal(isSnapshotSong(streamed), false);
});
