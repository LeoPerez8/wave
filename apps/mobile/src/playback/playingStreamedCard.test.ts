import assert from "node:assert/strict";
import { test } from "node:test";

import { catalogueOf, type NowPlayingSlot, type PlayingSongCardVersion } from "@wave/core";

import { itemActionStubs } from "../perf/itemActionStubs.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import { playingSongCardRows } from "./playingSongCardRows.ts";
import { toYtQueueTrack } from "./queueTracks.ts";
import { songMenuTarget } from "./songMenuTarget.ts";

/**
 * The playing streamed song's card (Now Playing's ⋮, the mini player's hold) plans from what the
 * queue saved of the song: its Go to Album opens the album its Search menu opens (#2738), and its Magic Queue starts from
 * the song (#2765).
 */

const opened: unknown[] = [];
const started: unknown[] = [];
const phone = { opened, started, ytMusic: true };
Object.assign(globalThis, { __streamedCard: phone });

const stubs = itemActionStubs({
  currentPath: `() => "/"`,
  ytMusicEnabled: "() => globalThis.__streamedCard.ytMusic",
  favoriteIdsNow: "() => new Set()",
  withoutFileVideosNow: "() => new Set()",
  dislikedSongsNow: "() => ({ ids: new Set(), videos: new Set() })",
  knownLibraryFinder: "() => () => null",
  currentLibraryFinder: "() => Promise.resolve(() => null)",
  linkRowsAhead: "() => () => undefined",
  leaveNowPlayingFor: "(navigate) => navigate()",
  openStreamedSongAlbum:
    "(song, album) => globalThis.__streamedCard.opened.push([song.album, album])",
  startMagicQueueFromStream:
    "(song, found, from) => globalThis.__streamedCard.started.push([song.videoId, found, from])",
  currentLocalisation: "() => ({ strings: { itemActions: { labels: {} } } })",
});
// What the card plans and names with runs for real, over a Library with nothing in it.
delete stubs["./actionTargets"];
delete stubs["./menuDestinations"];
delete stubs["./menuOnce"];
stubs["@/library/sectionSongs"] = stubModule(
  "export const collectionSongIds = null, genreSongs = null, itemSongs = null, playlistEntries = null, songsWithIds = null;",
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

/** The card's entries for [streamed], picked up from the queue saved before a restart. */
const cardActions = (streamed: Parameters<typeof toYtQueueTrack>[0]) => {
  const saved = JSON.parse(JSON.stringify(toYtQueueTrack(streamed, null)));
  const target = songMenuTarget(saved.id, saved);
  assert.ok(target?.kind === "stream");
  return songMenuActions(
    { kind: "track", items: [{ ytSong: target.song }] },
    { finish: () => {}, playing: true },
  );
};

const goToAlbum = (streamed: Parameters<typeof toYtQueueTrack>[0]) =>
  cardActions(streamed).find(({ action }) => action === "goToAlbum");

/** The rows [card] shows for the song, with [slots] in Now Playing. */
const rows = (card: PlayingSongCardVersion, slots: readonly NowPlayingSlot[]) => {
  const nothing = () => {};
  const { entries, more } = playingSongCardRows({
    actions: cardActions(song),
    card,
    slots,
    downloadKind: "download",
    shuffle: false,
    repeat: "off",
    labels: {
      party: catalogueOf("en").party,
      lyrics: "Lyrics",
      shuffle: "Shuffle",
      repeat: "Repeat",
      download: "Download",
    },
    toggleLyrics: nothing,
    toggleShuffle: nothing,
    cycleRepeat: nothing,
    download: nothing,
  });
  return [...entries, ...more];
};
const EMPTY_SLOTS = [null, null, null, null, null, null, null] as const;
const MAGIC_SLOT = ["magicQueue", null, null, null, null, null, null] as const;
const names = (shown: ReturnType<typeof rows>) => shown.map(({ action }) => action);

test("the full card lists Magic Queue third, and it starts one from the streamed song", async () => {
  phone.ytMusic = true;
  started.length = 0;
  // The slots never take an entry off the full card (story 37a).
  const full = rows("full", MAGIC_SLOT);
  assert.deepEqual(names(full).slice(0, 3), ["addToPlaylist", "lyrics", "magicQueue"]);
  full[2]?.onPress();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, [["shots", null, "menu"]]);
});

test("a hold on Now Playing's play/pause leaves Magic Queue out while a slot holds it", () => {
  phone.ytMusic = true;
  assert.ok(!names(rows("withoutSlots", MAGIC_SLOT)).includes("magicQueue"));
  assert.ok(names(rows("withoutSlots", EMPTY_SLOTS)).includes("magicQueue"));
});

test("with YT Music off the card has no Magic Queue", () => {
  phone.ytMusic = false;
  assert.ok(!names(rows("full", EMPTY_SLOTS)).includes("magicQueue"));
});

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
