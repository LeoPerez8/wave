import assert from "node:assert/strict";
import { test } from "node:test";

import { itemActionStubs } from "../perf/itemActionStubs.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import { toYtQueueTrack } from "./queueTracks.ts";
import { songMenuTarget } from "./songMenuTarget.ts";

/**
 * The playing streamed song's card (Now Playing's ⋮, the mini player's hold) plans from what the
 * queue saved of the song: its Go to Album opens the album its Search menu opens (#2738).
 */

const opened: unknown[] = [];
const phone = { opened, ytMusic: true };
Object.assign(globalThis, { __streamedAlbum: phone });

const stubs = itemActionStubs({
  currentPath: `() => "/"`,
  ytMusicEnabled: "() => globalThis.__streamedAlbum.ytMusic",
  favoriteIdsNow: "() => new Set()",
  withoutFileVideosNow: "() => new Set()",
  dislikedSongsNow: "() => ({ ids: new Set(), videos: new Set() })",
  knownLibraryFinder: "() => () => null",
  currentLibraryFinder: "() => Promise.resolve(() => null)",
  linkRowsAhead: "() => () => undefined",
  leaveNowPlayingFor: "(navigate) => navigate()",
  openStreamedSongAlbum:
    "(song, album) => globalThis.__streamedAlbum.opened.push([song.album, album])",
  currentLocalisation: "() => ({ strings: { itemActions: { labels: {} } } })",
});
// What the card plans and names with runs for real, over a Library with nothing in it.
delete stubs["./actionTargets"];
delete stubs["./menuDestinations"];
delete stubs["./menuOnce"];
stubs["@/library/sectionSongs"] = stubModule(
  "export const collectionSongIds = null, itemSongs = null, playlistEntries = null, songsWithIds = null;",
);
stubs["@/ytmusic/askYtMusic"] = stubModule("export const askYtMusic = null;");
stubs["./mixedEntries"] = stubModule("export const resolveMixedEntries = null;");
stubs["@/library/libraryMemory"] = stubModule(
  "export const albumRowInMemory = () => undefined, artistRowInMemory = () => undefined;",
);

const [{ songMenuActions }] = await loadWithStubs<[typeof import("./itemActions.ts")]>(
  [import.meta.resolve("./itemActions.ts")],
  stubs,
);

const song = {
  videoId: "shots",
  title: "Shots",
  artists: ["Imagine Dragons"],
  album: "Smoke + Mirrors",
  albumId: "MPREb_44oEVsBkAlc",
  durationMs: 232_000,
  artworkUrl: null,
  explicit: false,
};

/** Go to Album on the card of [streamed], picked up from the queue saved before a restart. */
const goToAlbum = (streamed: Parameters<typeof toYtQueueTrack>[0]) => {
  const saved = JSON.parse(JSON.stringify(toYtQueueTrack(streamed, null)));
  const target = songMenuTarget(saved.id, saved);
  assert.ok(target?.kind === "stream");
  return songMenuActions(
    { kind: "track", items: [{ ytSong: target.song }] },
    { finish: () => {}, playing: true },
  ).find(({ action }) => action === "goToAlbum");
};

test("a playing streamed song's card names its album and opens it, after a restart too", async () => {
  phone.ytMusic = true;
  opened.length = 0;
  const entry = goToAlbum(song);
  assert.deepEqual(entry?.destination, { line: "Smoke + Mirrors", thumb: null });
  entry?.onPress();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(opened, [["Smoke + Mirrors", "MPREb_44oEVsBkAlc"]]);
});

test("an album known only by its browse id leaves the row with its label alone", () => {
  phone.ytMusic = true;
  assert.deepEqual(goToAlbum({ ...song, album: null })?.destination, { line: null, thumb: null });
});

test("with no known album, or YT Music off, the card has no Go to Album", () => {
  phone.ytMusic = true;
  assert.equal(goToAlbum({ ...song, albumId: null }), undefined);
  phone.ytMusic = false;
  assert.equal(goToAlbum(song), undefined);
});
