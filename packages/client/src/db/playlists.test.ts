/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import {
  normalizeTrack,
  recordingMatchTitle,
  writePlaylistEntrySong,
  orderKeyBetween,
  playlistPlays,
  EMPTY_SYNC_TABLES,
  RECENT_WINDOW_DAYS,
  readPullPage,
  tryAgainSearches,
  writePlaylistYtSong,
  type PlayContext,
  type PlayEvent,
  type PlaylistSong,
  type UnavailableSong,
  type UnsearchedSong,
  type YtAlbumSong,
} from "@wave/core";
import { eq, sql } from "drizzle-orm";

import type { IndexedTrack } from "../types.ts";
import { libraryCounts } from "./counts.ts";
import { finishReplaySteps, readConnections, replayRead } from "./offThreadReads.ts";
import { creditSplits } from "./credits.ts";
import { recordPlay } from "./playHistory.ts";
import {
  addToPlaylist,
  appendPlaylistSongs,
  createPlaylist,
  deletePlaylist,
  finishPlaylistOpening,
  linkPlaylistEntries,
  markPlaylistsLinked,
  selectPlaylistLinkRevisions,
  movePlaylistItem,
  playlistLinkSteps,
  playlistOpeningSteps,
  readPlaylistLinks,
  readPlaylistOpening,
  writePlaylistLinks,
  removePlaylistItems,
  restorePlaylistItems,
  renamePlaylist,
  replacePlaylistSongs,
  selectPlaylist,
  selectPlaylistCovers,
  selectPlaylistEntries,
  selectPlaylistGraveyard,
  selectPlaylistHasGraveyard,
  selectPlaylistEntriesRevision,
  selectPlaylistPresence,
  selectPlaylists,
  selectPlaylistPlays,
  selectPlaylistsLastPlayed,
  selectPlaylistTotals,
  selectTrackPaths,
  selectUnsearchedEntries,
  settleTryAgain,
  settleUnsearchedEntries,
} from "./playlists.ts";
import { playlistWork, resetPlaylistWork } from "./playlistWork.ts";
import { saveBatch } from "./save.ts";
import * as schema from "./schema.ts";
import { selectChangesSince, selectPhoneId } from "./sync.ts";
import { applyPulledPage, selectUnpushed } from "./syncRows.ts";
import {
  addTrack,
  asyncReadClient,
  closeTestDatabase,
  countStatements,
  migrateTestDatabase,
  openTestDatabase,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";
import { deleteTracksById } from "./tracks.ts";

let db: TestDatabase;
let playlistId: number;
const ids: Record<string, number> = {};

const yt = (videoId: string, fields: Partial<YtAlbumSong> = {}): YtAlbumSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Radiohead"],
  album: "OK Computer",
  albumId: "MPREb_ok",
  durationMs: 180_000,
  artworkUrl: `https://lh3.googleusercontent.com/${videoId}`,
  explicit: false,
  ...fields,
});

const library = (title: string): PlaylistSong => ({ source: "library", trackId: ids[title] ?? -1 });
const stream = (song: YtAlbumSong): PlaylistSong => ({ source: "stream", song });
const unavailable = (title: string, fields: Partial<UnavailableSong> = {}): PlaylistSong => ({
  source: "unavailable",
  song: {
    title,
    artists: ["Radiohead"],
    album: "OK Computer",
    durationMs: 180_000,
    artworkUrl: null,
    reason: "notFound",
    ...fields,
  },
});

const newPlaylist = (name: string): number =>
  db
    .insert(schema.playlists)
    .values({ name, createdAt: 0, updatedAt: 0, changedAt: 0 })
    .returning()
    .get().id;

beforeEach(async () => {
  db = await openTestDatabase();
  for (const title of ["Airbag", "Bloom", "Creep", "Daydreaming"]) {
    ids[title] = addTrack(db, { title, album: "Mix", artist: "Radiohead" });
  }
  playlistId = newPlaylist("Drive");
  // Out of title order, with a gap between the order keys.
  const items: [string, number][] = [
    ["Daydreaming", 0],
    ["Airbag", 1],
    ["Creep", 5],
    ["Airbag", 7],
  ];
  for (const [title, position] of items) {
    db.insert(schema.playlistItems)
      .values({
        playlistId,
        trackId: ids[title] ?? -1,
        orderKey: `a${position}`,
        addedAt: 0,
        changedAt: 0,
      })
      .run();
  }
});

/** What the playlist lists, a YT Music entry as `yt:<title>`, an unavailable one as `unavailable:<title>`. */
const titlesOf = (
  id: number,
  page?: { offset: number; limit: number },
  scope?: "library" | "files",
) =>
  selectPlaylistEntries(db, id, page, scope).map((entry) =>
    entry.source === "library"
      ? entry.track.title
      : entry.source === "stream"
        ? `yt:${entry.song.title}`
        : `${entry.source}:${entry.song.title}`,
  );

const titles = (page?: { offset: number; limit: number }) => titlesOf(playlistId, page);

describe("selectPlaylistEntries", () => {
  test("lists a playlist's songs in playlist order, repeats included", () => {
    assert.deepEqual(titles(), ["Daydreaming", "Airbag", "Creep", "Airbag"]);
  });

  test("each row carries its playlist item", () => {
    const items = selectPlaylistEntries(db, playlistId).map((entry) => entry.itemId);
    assert.equal(new Set(items).size, 4);
  });

  test("a page is a window of that order", () => {
    assert.deepEqual(titles({ offset: 1, limit: 2 }), ["Airbag", "Creep"]);
    assert.deepEqual(titles({ offset: 4, limit: 2 }), []);
  });

  test("YT Music entries sit among the Library's songs, with what shows them", () => {
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { title: "Lucky" }))], 0);
    const entries = selectPlaylistEntries(db, playlistId);
    assert.deepEqual(entries.at(-1), {
      itemId: entries.at(-1)?.itemId,
      addedAt: 0,
      source: "stream",
      song: yt("a", { title: "Lucky" }),
    });
    assert.deepEqual(titles({ offset: 3, limit: 2 }), ["Airbag", "yt:Lucky"]);
  });
});

describe("appendPlaylistSongs", () => {
  test("Library and YT Music songs go at the end, in the order given", () => {
    const result = appendPlaylistSongs(
      db,
      playlistId,
      [
        stream(yt("a", { title: "Lucky" })),
        library("Bloom"),
        stream(yt("b", { title: "Reckoner" })),
      ],
      0,
    );
    assert.deepEqual([result.added, result.alreadyIn, result.itemIds.length], [3, 0, 3]);
    assert.deepEqual(titles(), [
      "Daydreaming",
      "Airbag",
      "Creep",
      "Airbag",
      "yt:Lucky",
      "Bloom",
      "yt:Reckoner",
    ]);
  });

  test("songs the playlist already holds are skipped, a YT Music one by its video id", () => {
    appendPlaylistSongs(db, playlistId, [stream(yt("a"))], 0);
    const result = appendPlaylistSongs(db, playlistId, [stream(yt("a")), library("Creep")], 0);
    assert.deepEqual([result.added, result.alreadyIn, result.itemIds.length], [0, 2, 0]);
  });

  test("decodes only the stored songs the batch could repeat, not the whole playlist", () => {
    appendPlaylistSongs(
      db,
      playlistId,
      ["a", "b", "c", "d", "e"].map((id) => stream(yt(id))),
      0,
    );
    resetPlaylistWork();
    const result = appendPlaylistSongs(
      db,
      playlistId,
      [stream(yt("c")), stream(yt("z")), library("Bloom"), library("Airbag")],
      0,
    );
    assert.deepEqual([result.added, result.alreadyIn, result.itemIds.length], [2, 2, 2]);
    assert.equal(playlistWork().decoded.get(playlistId), 1);
    assert.deepEqual(titles().slice(-2), ["yt:Song z", "Bloom"]);
  });

  test("a stored song that can't be read doesn't count as held", () => {
    db.insert(schema.playlistItems)
      .values({
        playlistId,
        ytSong: JSON.stringify({ videoId: "a", title: 7 }),
        orderKey: "a9",
        addedAt: 0,
        changedAt: 0,
      })
      .run();
    assert.equal(appendPlaylistSongs(db, playlistId, [stream(yt("a"))], 0).added, 1);
  });

  test("goes after the last entry, past entries two phones gave one key and removed ones", () => {
    const tied = newPlaylist("Tied");
    const entries: [string, string, string, boolean][] = [
      ["s2", "Creep", "a8", false],
      ["s1", "Airbag", "a8", false],
      ["s3", "Daydreaming", "a9", true],
    ];
    for (const [syncId, title, orderKey, deleted] of entries) {
      db.insert(schema.playlistItems)
        .values({
          playlistId: tied,
          syncId,
          trackId: ids[title] ?? -1,
          orderKey,
          deleted,
          addedAt: 0,
          changedAt: 0,
        })
        .run();
    }
    appendPlaylistSongs(db, tied, [library("Bloom"), library("Daydreaming")], 0);
    assert.deepEqual(titlesOf(tied), ["Airbag", "Creep", "Bloom", "Daydreaming"]);
  });
});

describe("removePlaylistItems", () => {
  const items = () => selectPlaylistEntries(db, playlistId);

  test("removes exactly the given entries; a repeat of the song left unchecked stays", () => {
    const [daydreaming, firstAirbag, creep] = items();
    removePlaylistItems(db, playlistId, [firstAirbag?.itemId ?? -1, creep?.itemId ?? -1], 1000);
    assert.deepEqual(titles(), ["Daydreaming", "Airbag"]);
    assert.equal(items()[0]?.itemId, daydreaming?.itemId);
  });

  test("removes YT Music entries as any other", () => {
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { title: "Lucky" }))], 0);
    removePlaylistItems(db, playlistId, [items().at(-1)?.itemId ?? -1], 1000);
    assert.deepEqual(titles(), ["Daydreaming", "Airbag", "Creep", "Airbag"]);
  });

  test("marks the playlist as edited", () => {
    removePlaylistItems(db, playlistId, [items()[0]?.itemId ?? -1], 1000);
    const playlist = db
      .select()
      .from(schema.playlists)
      .where(eq(schema.playlists.id, playlistId))
      .get();
    assert.equal(playlist?.updatedAt, 1000);
  });

  test("leaves other playlists' entries alone", () => {
    const otherId = newPlaylist("Other");
    removePlaylistItems(
      db,
      otherId,
      items().map((entry) => entry.itemId),
      1000,
    );
    assert.equal(items().length, 4);
  });
});

describe("replacePlaylistSongs", () => {
  test("the playlist then holds exactly the given songs, in that order", () => {
    replacePlaylistSongs(
      db,
      playlistId,
      [library("Creep"), stream(yt("a", { title: "Lucky" })), library("Bloom")],
      1000,
    );
    assert.deepEqual(titles(), ["Creep", "yt:Lucky", "Bloom"]);
  });

  test("marks the playlist as edited and keeps it (and its name)", () => {
    replacePlaylistSongs(db, playlistId, [library("Bloom")], 1000);
    const playlist = db
      .select()
      .from(schema.playlists)
      .where(eq(schema.playlists.id, playlistId))
      .get();
    assert.equal(playlist?.name, "Drive");
    assert.equal(playlist?.updatedAt, 1000);
  });
});

describe("linkPlaylistEntries", () => {
  test("an entry the Library gains becomes that song in the same place, in every playlist", () => {
    const otherId = newPlaylist("Other");
    const lucky = yt("a", { title: "Lucky", durationMs: 259_000 });
    appendPlaylistSongs(db, playlistId, [stream(lucky), library("Bloom")], 0);
    appendPlaylistSongs(db, otherId, [stream(lucky)], 0);
    const before = selectPlaylistEntries(db, playlistId).map((entry) => entry.itemId);

    const luckyId = addTrack(db, { title: "Lucky", artist: "Radiohead", durationMs: 260_000 });
    assert.equal(linkPlaylistEntries(db, 0, [luckyId]), 2);

    assert.deepEqual(titles(), ["Daydreaming", "Airbag", "Creep", "Airbag", "Lucky", "Bloom"]);
    assert.deepEqual(
      selectPlaylistEntries(db, playlistId).map((entry) => entry.itemId),
      before,
    );
    assert.deepEqual(titlesOf(otherId), ["Lucky"]);
  });

  test("a song that isn't the same recording leaves the entry streamed", () => {
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { title: "Lucky" }))], 0);
    const live = addTrack(db, { title: "Lucky", artist: "Radiohead", durationMs: 320_000 });
    assert.equal(linkPlaylistEntries(db, 0, [live]), 0);
    assert.equal(titles().at(-1), "yt:Lucky");
  });

  test("a scanned or downloaded batch links the entries it brings in", () => {
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { title: "Lucky" }))], 0);
    saveBatch(db, creditSplits(), [indexedTrack("Lucky", "Radiohead", 180_000)], [], [], 0);
    assert.equal(titles().at(-1), "Lucky");
  });

  test("a scan's batches can leave linking to its end, which links against the whole Library", () => {
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { title: "Lucky" }))], 0);
    saveBatch(db, creditSplits(), [indexedTrack("Lucky", "Radiohead", 180_000)], [], [], 0, {
      linkEntries: false,
    });
    assert.equal(titles().at(-1), "yt:Lucky");
    assert.equal(linkPlaylistEntries(db, 0), 1);
    assert.equal(titles().at(-1), "Lucky");
  });

  test("an entry whose song its playlist already holds from the Library is dropped, not doubled", () => {
    const luckyId = addTrack(db, { title: "Lucky", artist: "Radiohead", durationMs: 180_000 });
    ids.Lucky = luckyId;
    appendPlaylistSongs(db, playlistId, [library("Lucky"), stream(yt("a", { title: "Lucky" }))], 0);
    linkPlaylistEntries(db, 0, [luckyId]);
    assert.deepEqual(titles(), ["Daydreaming", "Airbag", "Creep", "Airbag", "Lucky"]);
  });

  test("of two entries of a playlist that become one Library song, the later is dropped", () => {
    const otherId = newPlaylist("Other");
    const uploads = [yt("a", { title: "Lucky" }), yt("b", { title: "Lucky", durationMs: 181_000 })];
    appendPlaylistSongs(db, playlistId, [stream(uploads[0]!), library("Bloom")], 0);
    appendPlaylistSongs(db, playlistId, [stream(uploads[1]!)], 1);
    appendPlaylistSongs(db, otherId, [stream(uploads[1]!)], 0);
    const luckyId = addTrack(db, { title: "Lucky", artist: "Radiohead", durationMs: 180_000 });
    linkPlaylistEntries(db, 0, [luckyId]);
    assert.deepEqual(titles(), ["Daydreaming", "Airbag", "Creep", "Airbag", "Lucky", "Bloom"]);
    assert.deepEqual(titlesOf(otherId), ["Lucky"]);
  });

  test("the entries' revision rises with any entry written, and not with the Library alone", () => {
    const before = selectPlaylistEntriesRevision(db);
    addTrack(db, { title: "Lucky", artist: "Radiohead" });
    assert.equal(selectPlaylistEntriesRevision(db), before);
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { title: "Lucky" }))], 0);
    const added = selectPlaylistEntriesRevision(db);
    assert.ok(added > before);
    // A link that changes nothing leaves it; one that links raises it.
    linkPlaylistEntries(db, 0, []);
    assert.equal(selectPlaylistEntriesRevision(db), added);
    linkPlaylistEntries(db, 0);
    assert.ok(selectPlaylistEntriesRevision(db) > added);
  });

  test("the revision a whole-Library link left is kept with the Library until entries change", () => {
    assert.deepEqual(selectPlaylistLinkRevisions(db), {
      entries: selectPlaylistEntriesRevision(db),
      linked: null,
    });
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { title: "Lucky" }))], 0);
    markPlaylistsLinked(db);
    const linked = selectPlaylistLinkRevisions(db);
    assert.equal(linked.linked, linked.entries);
    // Keeping it isn't an entry written.
    assert.equal(selectPlaylistEntriesRevision(db), linked.entries);
    appendPlaylistSongs(db, playlistId, [stream(yt("b", { title: "Reckoner" }))], 0);
    const after = selectPlaylistLinkRevisions(db);
    assert.ok(after.entries > linked.entries);
    assert.equal(after.linked, linked.entries);
  });

  test("deleting the Library song then takes its entries out, as for any Library song", () => {
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { title: "Lucky" }))], 0);
    const luckyId = addTrack(db, { title: "Lucky", artist: "Radiohead" });
    linkPlaylistEntries(db, 0, [luckyId]);
    deleteTracksById(db, [luckyId]);
    assert.deepEqual(titles(), ["Daydreaming", "Airbag", "Creep", "Airbag"]);
  });

  test("read, matched and written apart, it links what the whole link does", () => {
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { title: "Lucky" }))], 0);
    addTrack(db, { title: "Lucky", artist: "Radiohead", durationMs: 180_000 });
    const steps = playlistLinkSteps(readPlaylistLinks(db));
    let step = steps.next();
    let yields = 0;
    while (step.done !== true) {
      yields++;
      step = steps.next();
    }
    assert.ok(yields > 1);
    assert.equal(writePlaylistLinks(db, 0, step.value), 1);
    assert.equal(titles().at(-1), "Lucky");
  });

  test("read apart, an entry isn't linked to a song that left the Library before the write", () => {
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { title: "Lucky" }))], 0);
    const luckyId = addTrack(db, { title: "Lucky", artist: "Radiohead", durationMs: 180_000 });
    const steps = playlistLinkSteps(readPlaylistLinks(db));
    let step = steps.next();
    while (step.done !== true) step = steps.next();
    deleteTracksById(db, [luckyId]);
    assert.equal(writePlaylistLinks(db, 0, step.value), 0);
    assert.equal(titles().at(-1), "yt:Lucky");
  });
});

describe("a Library file leaving", () => {
  test("with its entries (a voice note a scan skips) takes them out of playlists; YT Music entries stay", () => {
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { title: "Lucky" }))], 0);
    deleteTracksById(db, [ids.Airbag ?? -1]);
    assert.deepEqual(titles(), ["Daydreaming", "Creep", "yt:Lucky"]);
  });
});

describe("selectPlaylistCovers", () => {
  test("a playlist's mosaic takes the covers of what it holds, YT Music's included", () => {
    const id = newPlaylist("Covers");
    const covered = (title: string, hash: string) =>
      addTrack(db, { title, album: title, artist: "Radiohead", artworkHash: hash });
    ids.One = covered("One", "h1");
    ids.Two = covered("Two", "h2");
    appendPlaylistSongs(
      db,
      id,
      [
        library("One"),
        stream(yt("a")),
        library("Two"),
        stream(yt("b", { artworkUrl: null })),
        stream(yt("c")),
      ],
      0,
    );
    assert.deepEqual(selectPlaylistCovers(db, id).get(id), {
      thumbPaths: [
        "/covers/h1.thumb.jpg",
        "https://lh3.googleusercontent.com/a",
        "/covers/h2.thumb.jpg",
        "https://lh3.googleusercontent.com/c",
      ],
      artworkPaths: [
        "/covers/h1.jpg",
        "https://lh3.googleusercontent.com/a",
        "/covers/h2.jpg",
        "https://lh3.googleusercontent.com/c",
      ],
    });
  });

  test("a cover repeated, or an unreadable entry, takes no tile; each playlist gets its own", () => {
    const id = newPlaylist("Repeats");
    const other = newPlaylist("Other");
    for (const [title, hash] of [
      ["One", "h1"],
      ["Two", "h2"],
      ["Three", "h3"],
    ] as const) {
      ids[title] = addTrack(db, { title, album: title, artist: "Radiohead", artworkHash: hash });
    }
    appendPlaylistSongs(db, id, [library("One")], 0);
    db.insert(schema.playlistItems)
      .values({ playlistId: id, ytSong: "not json", orderKey: "a1", addedAt: 0, changedAt: 0 })
      .run();
    // The same cover again, under other songs: one tile.
    db.insert(schema.playlistItems)
      .values({ playlistId: id, trackId: ids.One ?? -1, orderKey: "a2", addedAt: 0, changedAt: 0 })
      .run();
    appendPlaylistSongs(
      db,
      id,
      [stream(yt("a")), stream(yt("a2", { artworkUrl: yt("a").artworkUrl }))],
      0,
    );
    appendPlaylistSongs(db, id, [library("Two"), library("Three")], 0);
    appendPlaylistSongs(db, other, [library("Three")], 0);

    const covers = selectPlaylistCovers(db);
    assert.deepEqual(covers.get(id)?.thumbPaths, [
      "/covers/h1.thumb.jpg",
      "https://lh3.googleusercontent.com/a",
      "/covers/h2.thumb.jpg",
      "/covers/h3.thumb.jpg",
    ]);
    assert.deepEqual(covers.get(other), {
      thumbPaths: ["/covers/h3.thumb.jpg"],
      artworkPaths: ["/covers/h3.jpg"],
    });
  });
});

describe("selectPlaylistTotals", () => {
  test("counts and times every entry, YT Music's included", () => {
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { durationMs: 60_000 }))], 0);
    appendPlaylistSongs(db, playlistId, [stream(yt("b", { durationMs: null }))], 0);
    const empty = newPlaylist("Empty");
    const totals = selectPlaylistTotals(db);
    assert.deepEqual(totals.get(playlistId), {
      trackCount: 6,
      durationMs: 4 * 180_000 + 60_000,
      unavailableCount: 0,
      unknownLengthCount: 1,
    });
    assert.equal(totals.get(empty), undefined);
  });
});

describe("unavailable entries", () => {
  test("go in their place among the others, with what the source listed", () => {
    const within = unavailable("Within", { artworkUrl: "https://i.scdn.co/image/w" });
    appendPlaylistSongs(db, playlistId, [within, library("Bloom"), unavailable("Untitled")], 0);
    assert.deepEqual(titles().slice(4), ["unavailable:Within", "Bloom", "unavailable:Untitled"]);
    const entry = selectPlaylistEntries(db, playlistId)[4];
    assert.deepEqual(entry, { itemId: entry?.itemId, addedAt: 0, ...within });
  });

  test("an unavailable song the playlist holds isn't put in again, as an import going on after a restart gives it", () => {
    appendPlaylistSongs(db, playlistId, [unavailable("Within")], 0);
    const again = appendPlaylistSongs(
      db,
      playlistId,
      [unavailable("Within"), unavailable("Other")],
      0,
    );
    assert.deepEqual([again.added, again.alreadyIn, again.itemIds.length], [1, 1, 1]);
  });

  test("count in the playlist's songs and length, and are counted apart as unavailable", () => {
    appendPlaylistSongs(db, playlistId, [unavailable("Within", { durationMs: 60_000 })], 0);
    appendPlaylistSongs(db, playlistId, [stream(yt("a", { durationMs: 30_000 }))], 0);
    const totals = {
      trackCount: 6,
      durationMs: 4 * 180_000 + 90_000,
      unavailableCount: 1,
      unknownLengthCount: 0,
    };
    assert.deepEqual(selectPlaylistTotals(db).get(playlistId), totals);
    const page = selectPlaylist(db, playlistId)?.playlist;
    assert.deepEqual(
      [page?.trackCount, page?.durationMs, page?.unavailableCount],
      [6, totals.durationMs, 1],
    );
  });

  test("Android Auto, which lists what can play, leaves them out", () => {
    appendPlaylistSongs(
      db,
      playlistId,
      [unavailable("Within"), stream(yt("a", { title: "Lucky" }))],
      0,
    );
    assert.deepEqual(titlesOf(playlistId, undefined, "files"), [
      "Daydreaming",
      "Airbag",
      "Creep",
      "Airbag",
      "yt:Lucky",
    ]);
    assert.deepEqual(titlesOf(playlistId, { offset: 4, limit: 2 }, "files"), ["yt:Lucky"]);
  });

  test("one the Library gains becomes that song in its place; one it holds already is removed", () => {
    const other = newPlaylist("Other");
    appendPlaylistSongs(db, playlistId, [unavailable("Lucky"), library("Bloom")], 0);
    const luckyId = addTrack(db, { title: "Lucky", artist: "Radiohead", durationMs: 181_000 });
    ids.Lucky = luckyId;
    appendPlaylistSongs(db, other, [library("Lucky")], 0);
    appendPlaylistSongs(db, other, [unavailable("Lucky")], 1);
    assert.equal(linkPlaylistEntries(db, 1, [luckyId]), 2);
    assert.deepEqual(titles().slice(4), ["Lucky", "Bloom"]);
    assert.deepEqual(titlesOf(other), ["Lucky"]);
  });

  test("a scan links them too, against the whole Library", () => {
    appendPlaylistSongs(db, playlistId, [unavailable("Lucky")], 0);
    saveBatch(db, creditSplits(), [indexedTrack("Lucky", "Radiohead", 180_000)], [], [], 0, {
      linkEntries: false,
    });
    assert.equal(linkPlaylistEntries(db, 0), 1);
    assert.equal(titles().at(-1), "Lucky");
  });

  test("Try Again turns those found into YT Music entries in their place; one the playlist held first is removed", () => {
    const lucky = yt("lucky", { title: "Lucky", durationMs: 181_000 });
    const within = yt("within", { title: "Within", durationMs: 180_000 });
    appendPlaylistSongs(db, playlistId, [unavailable("Lucky"), stream(within)], 0);
    appendPlaylistSongs(db, playlistId, [unavailable("Within"), unavailable("Untitled")], 1);
    const searches = tryAgainSearches(selectPlaylistEntries(db, playlistId));
    assert.equal(searches.length, 3);
    const [luckySearch, withinSearch, untitledSearch] = searches;
    if (luckySearch === undefined || withinSearch === undefined || untitledSearch === undefined)
      throw new Error("three searches");
    const settled = settleTryAgain(
      db,
      playlistId,
      [
        { search: luckySearch, answer: { ok: true, songs: [lucky] } },
        { search: withinSearch, answer: { ok: true, songs: [within] } },
        { search: untitledSearch, answer: { ok: false, reason: "failed" } },
      ],
      1_000,
    );
    assert.deepEqual(settled, { found: 2, failed: 1 });
    assert.deepEqual(titles().slice(4), ["yt:Lucky", "yt:Within", "unavailable:Untitled"]);
    // Stamped for the Wave account: one entry rewritten, one removed.
    assert.deepEqual(
      changedEntries(999)
        .map(([, deleted]) => String(deleted))
        .toSorted(),
      ["false", "true"],
    );
  });

  test("Try Again keeps the one added first when the playlist took the song meanwhile", () => {
    const lucky = yt("lucky", { title: "Lucky", durationMs: 181_000 });
    appendPlaylistSongs(db, playlistId, [unavailable("Lucky"), library("Bloom")], 1);
    appendPlaylistSongs(db, playlistId, [stream(lucky)], 2);
    const [search] = tryAgainSearches(selectPlaylistEntries(db, playlistId));
    if (search === undefined) throw new Error("a search");
    const answered = [{ search, answer: { ok: true, songs: [lucky] } }] as const;
    assert.deepEqual(settleTryAgain(db, playlistId, answered, 1_000), { found: 1, failed: 0 });
    assert.deepEqual(titles().slice(4), ["yt:Lucky", "Bloom"]);
  });
});

describe("unsearched entries", () => {
  const listedSong = (title: string, fields: Partial<UnsearchedSong> = {}): UnsearchedSong => ({
    title,
    artists: ["Radiohead"],
    album: "OK Computer",
    durationMs: 180_000,
    artworkUrl: `https://i.scdn.co/image/${title}`,
    ...fields,
  });
  const unsearched = (title: string, fields: Partial<UnsearchedSong> = {}): PlaylistSong => ({
    source: "unsearched",
    song: listedSong(title, fields),
  });

  test("go in their place among the others, with what Spotify listed", () => {
    const lucky = unsearched("Lucky");
    appendPlaylistSongs(db, playlistId, [lucky, library("Bloom")], 0);
    assert.deepEqual(titles().slice(4), ["unsearched:Lucky", "Bloom"]);
    const entry = selectPlaylistEntries(db, playlistId)[4];
    assert.deepEqual(entry, { itemId: entry?.itemId, addedAt: 0, ...lucky });
  });

  test("one the playlist holds isn't put in again, so a copy goes in once", () => {
    appendPlaylistSongs(db, playlistId, [unsearched("Lucky")], 0);
    const again = appendPlaylistSongs(
      db,
      playlistId,
      [unsearched("Lucky"), unsearched("Lucky", { durationMs: 1000 })],
      0,
    );
    assert.deepEqual([again.added, again.alreadyIn, again.itemIds.length], [1, 1, 1]);
  });

  test("count as songs, never as unavailable, and Android Auto lists them", () => {
    appendPlaylistSongs(
      db,
      playlistId,
      [unsearched("Lucky", { durationMs: 60_000 }), unavailable("Within")],
      0,
    );
    const totals = {
      trackCount: 6,
      durationMs: 5 * 180_000 + 60_000,
      unavailableCount: 1,
      unknownLengthCount: 0,
    };
    assert.deepEqual(selectPlaylistTotals(db).get(playlistId), totals);
    const page = selectPlaylist(db, playlistId)?.playlist;
    assert.deepEqual([page?.trackCount, page?.unavailableCount], [6, 1]);
    assert.deepEqual(titlesOf(playlistId, undefined, "files").slice(4), ["unsearched:Lucky"]);
  });

  test("their Spotify cover is in the playlist's mosaic", () => {
    const other = newPlaylist("Imported");
    appendPlaylistSongs(db, other, [unsearched("Lucky")], 0);
    assert.deepEqual(selectPlaylistCovers(db, other).get(other)?.thumbPaths, [
      "https://i.scdn.co/image/Lucky",
    ]);
  });

  test("found, it becomes the YT Music song in every playlist holding it; one holding that song loses it", () => {
    const other = newPlaylist("Other");
    const third = newPlaylist("Third");
    const lucky = yt("lucky", { title: "Lucky" });
    appendPlaylistSongs(db, playlistId, [unsearched("Lucky"), library("Bloom")], 0);
    appendPlaylistSongs(db, other, [unsearched("Lucky")], 0);
    appendPlaylistSongs(db, third, [stream(lucky)], 0);
    appendPlaylistSongs(db, third, [unsearched("Lucky")], 1);
    const settled = settleUnsearchedEntries(db, listedSong("Lucky"), stream(lucky), 1_000);
    assert.deepEqual(settled, {
      rewritten: 2,
      removed: 1,
      playlistIds: [playlistId, other, third],
    });
    assert.deepEqual(titles().slice(4), ["yt:Lucky", "Bloom"]);
    assert.deepEqual(titlesOf(other), ["yt:Lucky"]);
    assert.deepEqual(titlesOf(third), ["yt:Lucky"]);
    // Stamped for the Wave account, so the other phones settle it too.
    assert.deepEqual(
      changedEntries(999)
        .map(([, deleted]) => String(deleted))
        .toSorted(),
      ["false", "false", "true"],
    );
  });

  test("found as a song the playlist took later, it stays in its place and the later one goes", () => {
    const lucky = yt("lucky", { title: "Lucky" });
    appendPlaylistSongs(db, playlistId, [unsearched("Lucky"), library("Bloom")], 1);
    appendPlaylistSongs(db, playlistId, [stream(lucky)], 2);
    assert.deepEqual(settleUnsearchedEntries(db, listedSong("Lucky"), stream(lucky), 1_000), {
      rewritten: 1,
      removed: 1,
      playlistIds: [playlistId],
    });
    assert.deepEqual(titles().slice(4), ["yt:Lucky", "Bloom"]);
  });

  test("not found, it's unavailable in its place; a song listed otherwise is left alone", () => {
    appendPlaylistSongs(
      db,
      playlistId,
      [unsearched("Lucky"), unsearched("Lucky", { album: "Live" })],
      0,
    );
    // Settled by what the queue knows of it, which keeps no cover: each entry keeps its own.
    const known = listedSong("Lucky", { artworkUrl: null });
    const becomes: PlaylistSong = { source: "unavailable", song: { ...known, reason: "notFound" } };
    assert.deepEqual(settleUnsearchedEntries(db, known, becomes, 1_000), {
      rewritten: 1,
      removed: 0,
      playlistIds: [playlistId],
    });
    assert.deepEqual(titles().slice(4), ["unavailable:Lucky", "unsearched:Lucky"]);
    const entry = selectPlaylistEntries(db, playlistId)[4];
    assert.deepEqual(entry?.source === "unavailable" && entry.song, {
      ...listedSong("Lucky"),
      reason: "notFound",
    });
    assert.equal(selectPlaylist(db, playlistId)?.playlist.unavailableCount, 1);
  });

  test("settling a song finds the entries holding it through an index, never every playlist's entries", () => {
    const other = newPlaylist("Imported");
    appendPlaylistSongs(
      db,
      other,
      Array.from({ length: 50 }, (_, at) => unsearched(`Song ${at}`)),
      0,
    );
    appendPlaylistSongs(db, playlistId, [unsearched("Lucky")], 0);
    const lucky = yt("lucky", { title: "Lucky" });
    const { result, queries } = traceQueries(db, () =>
      settleUnsearchedEntries(db, listedSong("Lucky"), stream(lucky), 1_000),
    );
    assert.deepEqual(result, { rewritten: 1, removed: 0, playlistIds: [playlistId] });
    const plans = queries.map((query) => query.plan.join("; ")).join("; ");
    assert.match(plans, /playlist_items_unsearched_title_idx/);
    assert.doesNotMatch(plans, /SCAN playlist_items\b/);
  });

  test("the background fill reads each playlist's unsearched songs, top to bottom", () => {
    const other = newPlaylist("Imported");
    const gone = newPlaylist("Gone");
    appendPlaylistSongs(
      db,
      playlistId,
      [unsearched("Lucky"), unavailable("Within"), unsearched("Airbag")],
      0,
    );
    appendPlaylistSongs(db, other, [unsearched("Karma Police"), unsearched("Lucky")], 0);
    appendPlaylistSongs(db, gone, [unsearched("Exit Music")], 0);
    const collaborativeId = db
      .select({ syncId: schema.playlists.syncId })
      .from(schema.playlists)
      .where(eq(schema.playlists.id, playlistId))
      .get()?.syncId;
    if (collaborativeId === undefined) throw new Error("Drive needs a sync id");
    db.insert(schema.collaborations)
      .values({
        playlistSyncId: collaborativeId,
        owned: true,
        ownerAccountId: "owner",
        members: JSON.stringify([]),
      })
      .run();
    deletePlaylist(db, gone, 0);
    const [airbag] = selectPlaylistEntries(db, playlistId).slice(-1);
    if (airbag === undefined) throw new Error("Airbag is in the playlist");
    movePlaylistItem(db, playlistId, airbag.itemId, 0, 0);
    assert.deepEqual(
      selectUnsearchedEntries(db).map(({ playlistId: id, songs }) => [
        id,
        songs.map((song) => song.title),
      ]),
      [
        [playlistId, ["Airbag", "Lucky"]],
        [other, ["Karma Police", "Lucky"]],
      ],
    );
    assert.deepEqual(selectUnsearchedEntries(db)[0]?.songs[1], listedSong("Lucky"));
  });

  test("one the Library gains becomes that song in its place", () => {
    appendPlaylistSongs(db, playlistId, [unsearched("Lucky")], 0);
    const luckyId = addTrack(db, { title: "Lucky", artist: "Radiohead", durationMs: 181_000 });
    assert.equal(linkPlaylistEntries(db, 0, [luckyId]), 1);
    assert.equal(titles().at(-1), "Lucky");
  });
});

describe("selectTrackPaths", () => {
  test("lists every track's file with its id, for matching playlist files by path", () => {
    assert.deepEqual(
      selectTrackPaths(db).toSorted((a, b) => a.id - b.id),
      ["Airbag", "Bloom", "Creep", "Daydreaming"].map((title) => ({
        id: ids[title],
        path: `/Music/Mix/${title}.mp3`,
      })),
    );
  });
});

/** The entries changed after [since], as [title, deleted] (the fixture's songs). */
const changedEntries = (since: number) => {
  const titleOf = new Map(
    ["Airbag", "Bloom", "Creep", "Daydreaming"].map((title) => [ids[title], title] as const),
  );
  return selectChangesSince(db, since).entries.map((row) => [
    row.trackId === null ? "yt" : titleOf.get(row.trackId),
    row.deleted,
  ]);
};

describe("movePlaylistItem", () => {
  const itemOf = (index: number) => selectPlaylistEntries(db, playlistId)[index]?.itemId ?? -1;

  test("moves an entry down, up, to the top and to the end", () => {
    movePlaylistItem(db, playlistId, itemOf(0), 2, 1_000);
    assert.deepEqual(titles(), ["Airbag", "Creep", "Daydreaming", "Airbag"]);
    movePlaylistItem(db, playlistId, itemOf(3), 1, 1_001);
    assert.deepEqual(titles(), ["Airbag", "Airbag", "Creep", "Daydreaming"]);
    movePlaylistItem(db, playlistId, itemOf(2), 0, 1_002);
    assert.deepEqual(titles(), ["Creep", "Airbag", "Airbag", "Daydreaming"]);
    movePlaylistItem(db, playlistId, itemOf(0), 9, 1_003);
    assert.deepEqual(titles(), ["Airbag", "Airbag", "Daydreaming", "Creep"]);
  });

  test("changes the moved entry only, stamped by this phone", () => {
    const creep = itemOf(2);
    movePlaylistItem(db, playlistId, creep, 0, 1_000);
    const changes = selectChangesSince(db, 999).entries;
    assert.deepEqual(
      changes.map((row) => [row.itemId, row.changedAt, row.phoneId]),
      [[creep, 1_000, selectPhoneId(db)]],
    );
  });

  test("an entry dropped between two that two phones gave one key lands there", () => {
    // As merging two phones' additions at one place can leave it: Creep and the second Airbag share a key.
    const [daydreaming, airbag, creep, lastAirbag] = selectPlaylistEntries(db, playlistId);
    db.update(schema.playlistItems)
      .set({ orderKey: "a5" })
      .where(eq(schema.playlistItems.id, lastAirbag?.itemId ?? -1))
      .run();
    // The entry ids order the two, whichever comes first.
    const [first, second] = selectPlaylistEntries(db, playlistId).slice(2);
    movePlaylistItem(db, playlistId, daydreaming?.itemId ?? -1, 2, 1_000);
    assert.deepEqual(
      selectPlaylistEntries(db, playlistId).map((entry) => entry.itemId),
      [airbag?.itemId, first?.itemId, daydreaming?.itemId, second?.itemId],
    );
    assert.deepEqual(
      [first?.itemId, second?.itemId].toSorted(),
      [creep?.itemId, lastAirbag?.itemId].toSorted(),
    );
  });
});

describe("tombstones", () => {
  test("removed entries stay as tombstones, stamped by this phone, that nothing lists or counts", () => {
    const [daydreaming, airbag] = selectPlaylistEntries(db, playlistId);
    removePlaylistItems(db, playlistId, [daydreaming?.itemId ?? -1, airbag?.itemId ?? -1], 1_000);
    assert.deepEqual(changedEntries(999), [
      ["Daydreaming", true],
      ["Airbag", true],
    ]);
    assert.ok(
      selectChangesSince(db, 999).entries.every((row) => row.phoneId === selectPhoneId(db)),
    );
    assert.deepEqual(titles(), ["Creep", "Airbag"]);
    assert.equal(selectPlaylistTotals(db, playlistId).get(playlistId)?.trackCount, 2);
  });

  test("a song removed from a playlist can be added again", () => {
    removePlaylistItems(
      db,
      playlistId,
      [selectPlaylistEntries(db, playlistId)[2]?.itemId ?? -1],
      1_000,
    );
    assert.equal(appendPlaylistSongs(db, playlistId, [library("Creep")], 1_001).added, 1);
    assert.deepEqual(titles(), ["Daydreaming", "Airbag", "Airbag", "Creep"]);
  });

  test("replacing a playlist's songs leaves the songs it held as tombstones", () => {
    replacePlaylistSongs(db, playlistId, [library("Bloom")], 1_000);
    assert.deepEqual(changedEntries(999).toSorted(), [
      ["Airbag", true],
      ["Airbag", true],
      ["Bloom", false],
      ["Creep", true],
      ["Daydreaming", true],
    ]);
  });

  test("a deleted playlist and its entries stay as tombstones; it isn't listed or opened, and its name is free", () => {
    deletePlaylist(db, playlistId, 1_000);
    assert.deepEqual(
      selectPlaylists(db).map((row) => row.name),
      [],
    );
    assert.equal(selectPlaylist(db, playlistId), null);
    assert.equal(libraryCounts(db).playlists, 0);
    assert.throws(() => addToPlaylist(db, playlistId, [library("Bloom")], 1_001));
    const changes = selectChangesSince(db, 999);
    assert.deepEqual(
      changes.playlists.map((row) => [row.name, row.deleted, row.changedAt]),
      [["Drive", true, 1_000]],
    );
    assert.ok(changes.entries.length === 4 && changes.entries.every((row) => row.deleted));
    createPlaylist(db, "Drive", [], 1_002);
    assert.deepEqual(
      selectPlaylists(db).map((row) => row.name),
      ["Drive"],
    );
  });

  test("a YT Music entry the Library gains is stamped, and one dropped as a double is a tombstone", () => {
    appendPlaylistSongs(
      db,
      playlistId,
      [stream(yt("a", { title: "Lucky" })), stream(yt("b", { title: "Creep" }))],
      500,
    );
    const [lucky, creep] = selectPlaylistEntries(db, playlistId).slice(-2);
    saveBatch(db, creditSplits(), [indexedTrack("Lucky", "Radiohead", 180_000)], [], [], 999, {
      linkEntries: false,
    });
    // The whole Library: Lucky is new, and the playlist holds Creep already.
    linkPlaylistEntries(db, 1_000);
    assert.deepEqual(
      selectChangesSince(db, 999).entries.map((row) => [
        row.itemId,
        row.trackId !== null,
        row.deleted,
      ]),
      [
        // Linked: now the Library's song.
        [lucky?.itemId, true, false],
        // Dropped: the YT Music entry as it was, removed.
        [creep?.itemId, false, true],
      ],
    );
    assert.deepEqual(titles(), ["Daydreaming", "Airbag", "Creep", "Airbag", "Lucky"]);
  });
});

describe("playlists made and renamed here", () => {
  test("a new playlist has an id of its own, and its songs order keys in the order given", () => {
    const made = createPlaylist(db, "Mix", [library("Creep"), library("Airbag")], 1_000);
    const changes = selectChangesSince(db, 999);
    assert.deepEqual(
      changes.playlists.map((row) => [row.id, row.name, row.deleted]),
      [[made.playlistId, "Mix", false]],
    );
    assert.match(changes.playlists[0]?.syncId ?? "", /^[0-9a-f]{32}$/);
    assert.deepEqual(
      changes.entries.map((row) => row.orderKey),
      [orderKeyBetween(null, null), orderKeyBetween(orderKeyBetween(null, null), null)],
    );
    assert.deepEqual(titlesOf(made.playlistId), ["Creep", "Airbag"]);
  });

  test("renaming stamps the playlist; two changes in one millisecond still get two times", () => {
    renamePlaylist(db, playlistId, "Night Drive", 1_000);
    renamePlaylist(db, playlistId, "Late Drive", 1_000);
    assert.deepEqual(
      selectChangesSince(db, 999).playlists.map((row) => [row.name, row.changedAt]),
      [["Late Drive", 1_001]],
    );
  });
});

/** Plays started from playlist [id]. */
const fromPlaylist = (id: number): PlayContext => ({ kind: "playlist", id: String(id) });

describe("sorting the Playlists list", () => {
  test("each playlist is listed with when it was made", () => {
    const made = createPlaylist(db, "Mix", [], 4_000);
    assert.deepEqual(
      selectPlaylists(db).map((row) => [row.name, row.createdAt]),
      [
        ["Drive", 0],
        ["Mix", 4_000],
      ],
    );
    assert.equal(selectPlaylist(db, made.playlistId)?.playlist.createdAt, 4_000);
  });

  test("a playlist last played when the latest song played from it started", () => {
    const other = newPlaylist("Other");
    newPlaylist("Never played");
    const play = (title: string, startedAt: number, context: PlayContext | null) =>
      recordPlay(db, {
        trackId: String(ids[title]),
        context,
        startedAt,
        listenedMs: 1_000,
        durationMs: 180_000,
        endReason: "skipped",
        counted: false,
        source: "phone",
      });
    play("Airbag", 1_000, fromPlaylist(playlistId));
    play("Creep", 5_000, fromPlaylist(playlistId));
    play("Bloom", 3_000, fromPlaylist(other));
    // Played from elsewhere: an album, Play Next.
    play("Bloom", 9_000, { kind: "album", id: String(playlistId) });
    play("Creep", 9_500, null);
    assert.deepEqual(
      selectPlaylistsLastPlayed(db),
      new Map([
        [playlistId, 5_000],
        [other, 3_000],
      ]),
    );
  });

  test("a streamed song played from a playlist counts as playing it", () => {
    recordPlay(db, {
      trackId: String(ids.Airbag),
      context: fromPlaylist(playlistId),
      startedAt: 1_000,
      listenedMs: 1_000,
      durationMs: 180_000,
      endReason: "skipped",
      counted: false,
      source: "phone",
    });
    recordPlay(
      db,
      {
        trackId: "yt:v-lucky",
        context: fromPlaylist(playlistId),
        startedAt: 4_000,
        listenedMs: 1_000,
        durationMs: 180_000,
        endReason: "skipped",
        counted: false,
        source: "phone",
      },
      false,
      {
        videoId: "v-lucky",
        title: "Lucky",
        artists: ["Radiohead"],
        album: "OK Computer",
        durationMs: 260_000,
        artworkUrl: null,
        explicit: false,
        albumId: null,
      },
    );
    assert.deepEqual(selectPlaylistsLastPlayed(db), new Map([[playlistId, 4_000]]));
  });

  test("when each playlist was last played is read from an index, never the whole play history", () => {
    for (let at = 1; at <= 200; at += 1) {
      recordPlay(db, {
        trackId: String(ids.Airbag),
        context: at % 4 === 0 ? fromPlaylist(playlistId) : { kind: "album", id: "1" },
        startedAt: at * 1_000,
        listenedMs: 1_000,
        durationMs: 180_000,
        endReason: "skipped",
        counted: false,
        source: "phone",
      });
    }
    const { result, queries } = traceQueries(db, () => selectPlaylistsLastPlayed(db));
    assert.deepEqual(result, new Map([[playlistId, 200_000]]));
    const plans = queries
      .filter((query) => query.sql.includes("play_events"))
      .map((query) => query.plan.join("; "));
    assert.equal(plans.length, 1);
    for (const plan of plans) {
      assert.match(plan, /SEARCH play_events USING COVERING INDEX play_events_context_idx/);
      assert.doesNotMatch(plan, /TEMP B-TREE/);
    }
  });
});

describe("From your library's plays", () => {
  const DAY_MS = 86_400_000;
  const NOW = 100 * DAY_MS;
  /** Plays as Core's `playlistPlays` takes them, each also recorded in the database. */
  const recorded: PlayEvent[] = [];
  const play = (
    startedAt: number,
    context: PlayContext | null,
    { counted = true, trackId = String(ids.Airbag) } = {},
  ) => {
    const event: PlayEvent = {
      trackId,
      context,
      startedAt,
      listenedMs: 60_000,
      durationMs: 180_000,
      endReason: "completed",
      counted,
      source: "phone",
    };
    recorded.push(event);
    if (!trackId.startsWith("yt:")) return recordPlay(db, event);
    recordPlay(db, event, false, {
      videoId: trackId.slice(3),
      title: "Lucky",
      artists: ["Radiohead"],
      album: "OK Computer",
      durationMs: 260_000,
      artworkUrl: null,
      explicit: false,
      albumId: null,
    });
  };

  test("each playlist's counted plays, those of the last 14 days apart, as Core counts them", () => {
    recorded.length = 0;
    const other = newPlaylist("Other");
    newPlaylist("Never played");
    const edge = NOW - RECENT_WINDOW_DAYS * DAY_MS;
    play(NOW - DAY_MS, fromPlaylist(playlistId));
    play(NOW - 2 * DAY_MS, fromPlaylist(playlistId), { trackId: "yt:v-lucky" });
    play(edge, fromPlaylist(playlistId));
    play(edge - 1, fromPlaylist(playlistId));
    play(NOW - 3 * DAY_MS, fromPlaylist(playlistId), { counted: false });
    play(NOW - 40 * DAY_MS, fromPlaylist(other));
    play(NOW - 41 * DAY_MS, fromPlaylist(other));
    // Played from elsewhere: an album with the playlist's number, Play Next.
    play(NOW - DAY_MS, { kind: "album", id: String(other) });
    play(NOW - DAY_MS, null);
    const plays = selectPlaylistPlays(db, NOW);
    assert.deepEqual(plays, [
      { id: playlistId, recentPlays: 3, plays: 4, latestPlayAt: NOW - DAY_MS },
      { id: other, recentPlays: 0, plays: 2, latestPlayAt: NOW - 40 * DAY_MS },
    ]);
    assert.deepEqual(plays, playlistPlays(recorded, NOW));
  });

  test("a playlist with only uncounted plays has none", () => {
    recorded.length = 0;
    play(NOW - DAY_MS, fromPlaylist(playlistId), { counted: false });
    assert.deepEqual(selectPlaylistPlays(db, NOW), []);
  });

  test("a play from another device counts for its playlist here, never for the one with its number", async () => {
    recorded.length = 0;
    const remote = await openTestDatabase();
    try {
      const senderPlaylist = newPlaylist("Sender playlist");
      db.update(schema.playlists)
        .set({ syncId: "playlist-stable-id" })
        .where(eq(schema.playlists.id, senderPlaylist))
        .run();
      remote
        .insert(schema.playlists)
        .values({ name: "First local playlist", createdAt: 0, updatedAt: 0, changedAt: 0 })
        .run();
      const localCollision = remote
        .insert(schema.playlists)
        .values({ name: "Unrelated playlist", createdAt: 0, updatedAt: 0, changedAt: 0 })
        .returning()
        .get().id;
      play(NOW - DAY_MS, fromPlaylist(senderPlaylist), { trackId: "yt:sync-play" });
      // A play goes to the account once it's over: the next one ends it.
      play(NOW, null);
      assert.equal(senderPlaylist, localCollision);
      const changes = selectUnpushed(db, 100, () => null).rows;
      const syncedPlay = changes.plays[0];
      assert.ok(syncedPlay);
      const page = readPullPage(
        JSON.stringify({ ...EMPTY_SYNC_TABLES, ...changes, cursor: "1", more: false }),
      );
      assert.ok(page);
      applyPulledPage(remote, page, new Map(), NOW);
      const receivedPlaylist = remote
        .select({ id: schema.playlists.id })
        .from(schema.playlists)
        .where(eq(schema.playlists.syncId, "playlist-stable-id"))
        .get()?.id;
      assert.ok(receivedPlaylist);
      assert.notEqual(receivedPlaylist, localCollision);
      const legacy = readPullPage(
        JSON.stringify({
          ...EMPTY_SYNC_TABLES,
          plays: [
            {
              ...syncedPlay,
              id: "legacy-play-with-local-context",
              contextPlaylistId: null,
              contextId: String(localCollision),
            },
          ],
          cursor: "2",
          more: false,
        }),
      );
      assert.ok(legacy);
      applyPulledPage(remote, legacy, new Map(), NOW);
      assert.deepEqual(
        selectPlaylistPlays(remote, NOW).map(({ id }) => id),
        [receivedPlaylist],
      );
    } finally {
      closeTestDatabase(remote);
    }
  });

  test("the plays are read from their kept counts and the partial days' plays, never the whole play history", () => {
    recorded.length = 0;
    for (let at = 1; at <= 200; at += 1)
      play(at * 1_000, at % 4 === 0 ? fromPlaylist(playlistId) : { kind: "album", id: "1" });
    const { result, queries } = traceQueries(db, () => selectPlaylistPlays(db, NOW));
    assert.deepEqual(result, playlistPlays(recorded, NOW));
    const plans = queries
      .filter((query) => query.sql.includes("play_events"))
      .map((query) => query.plan.join("; "));
    assert.equal(plans.length, 1);
    // Kept since #1349: only the window's partial days' plays are read, through their start.
    for (const plan of plans) {
      assert.match(plan, /SEARCH play_events USING INDEX play_events_started_at_idx/);
      assert.doesNotMatch(plan, /SCAN play_events/);
    }
  });
});

describe("migration 0024", () => {
  test("plays from before the play contexts' index read the same, through it", async () => {
    const old = await openTestDatabase({ through: "0023_play_totals" });
    const track = addTrack(old, { title: "Airbag", album: "Mix", artist: "Radiohead" });
    // Only the plays are read: the playlist itself needn't exist.
    const id = 42;
    for (const [startedAt, context] of [
      [2_000, fromPlaylist(id)],
      [7_000, fromPlaylist(id)],
      [9_000, null],
    ] as const) {
      // Seed the old version's columns, before playback snapshots existed.
      old.run(sql`INSERT INTO play_events
        (track_id, context_type, context_id, started_at, listened_ms, duration_ms, end_reason, counted, source)
        VALUES (${track}, ${context?.kind ?? null}, ${context?.id ?? null}, ${startedAt}, 1000, 180000, 'skipped', 0, 'phone')`);
    }

    await migrateTestDatabase(old);

    const { result, queries } = traceQueries(old, () => selectPlaylistsLastPlayed(old));
    assert.deepEqual(result, new Map([[id, 7_000]]));
    assert.match(
      queries.map((query) => query.plan.join("; ")).join("; "),
      /play_events_context_idx/,
    );
  });
});

describe("migration 0025", () => {
  test("unsearched entries from before the titles' index settle the same, through it", async () => {
    const old = await openTestDatabase({ through: "0024_play_contexts" });
    const lucky: UnsearchedSong = {
      title: "Lucky",
      artists: ["Radiohead"],
      album: "OK Computer",
      durationMs: 180_000,
      artworkUrl: null,
    };
    const unsearched: PlaylistSong = { source: "unsearched", song: lucky };
    // Plain SQL: drizzle would name columns later migrations add.
    old.run(sql`INSERT INTO playlists (sync_id, name, created_at, updated_at, changed_at, phone_id)
      VALUES ('imported', 'Imported', 0, 0, 0, (SELECT phone_id FROM phone))`);
    const id = old.select({ id: schema.playlists.id }).from(schema.playlists).get()?.id ?? -1;
    for (const [at, song] of [
      unsearched,
      { ...unsearched, song: { ...lucky, album: "Live" } },
    ].entries()) {
      old.run(sql`INSERT INTO playlist_items (sync_id, playlist_id, yt_song, order_key, added_at, changed_at, phone_id)
        VALUES (${`old-${at}`}, ${id}, ${writePlaylistEntrySong(song)}, ${at === 0 ? "a0" : "a1"}, 0, 0, (SELECT phone_id FROM phone))`);
    }

    await migrateTestDatabase(old);

    const { result, queries } = traceQueries(old, () =>
      settleUnsearchedEntries(old, lucky, stream(yt("lucky", { title: "Lucky" })), 1_000),
    );
    assert.deepEqual(result, { rewritten: 1, removed: 0, playlistIds: [id] });
    assert.deepEqual(
      selectPlaylistEntries(old, id).map((entry) => entry.source),
      ["stream", "unsearched"],
    );
    assert.match(
      queries.map((query) => query.plan.join("; ")).join("; "),
      /playlist_items_unsearched_title_idx/,
    );
  });
});

describe("migration 0016", () => {
  test("playlists from before YT Music entries come through unchanged", async () => {
    const old = await openTestDatabase({ through: "0015_tag_credits" });
    const a = addTrack(old, { title: "Airbag", album: "Mix", artist: "Radiohead" });
    const b = addTrack(old, { title: "Bloom", album: "Mix", artist: "Radiohead" });
    const id = old.get<{ id: number }>(
      sql`INSERT INTO playlists (name, created_at, updated_at) VALUES ('Old', 0, 0) RETURNING id`,
    )!.id;
    for (const [trackId, position] of [
      [b, 0],
      [a, 3],
      [b, 4],
    ] as const) {
      old.run(
        sql`INSERT INTO playlist_items (playlist_id, track_id, position, added_at) VALUES (${id}, ${trackId}, ${position}, 0)`,
      );
    }
    const itemIds = old
      .all<{ id: number }>(sql`SELECT id FROM playlist_items ORDER BY position`)
      .map((row) => row.id);

    await migrateTestDatabase(old);

    const entries = selectPlaylistEntries(old, id);
    assert.deepEqual(
      entries.map((entry) => (entry.source === "library" ? entry.track.title : "yt")),
      ["Bloom", "Airbag", "Bloom"],
    );
    assert.deepEqual(
      entries.map((entry) => entry.itemId),
      itemIds,
    );
    // New entries keep counting on from the old ones.
    appendPlaylistSongs(old, id, [{ source: "stream", song: yt("a") }], 0);
    const last = selectPlaylistEntries(old, id).at(-1)?.itemId ?? 0;
    assert.ok(last > Math.max(...itemIds));
  });
});

/** A track as the scanner reports it, for saving a batch. */
const indexedTrack = (title: string, artist: string, durationMs: number): IndexedTrack => ({
  ...normalizeTrack({ path: `/Music/New/${title}.mp3`, title, artist, album: "New", durationMs }),
  sizeBytes: 1_000,
  modifiedAt: 0,
  sampleRate: null,
  bitrateKbps: null,
  artworkHash: null,
  hasLyrics: false,
  explicit: "unknown",
});

describe("playlist removal Undo", () => {
  test("restores the original removed entries in their previous order without undoing later additions", () => {
    const original = selectPlaylistEntries(db, playlistId);
    const removal = removePlaylistItems(
      db,
      playlistId,
      [original[0]!.itemId, original[2]!.itemId],
      1000,
    );
    addToPlaylist(db, playlistId, [library("Bloom")], 1001);
    restorePlaylistItems(db, removal, 1002);
    assert.deepEqual(
      selectPlaylistEntries(db, playlistId)
        .map(({ itemId }) => itemId)
        .slice(0, 4),
      original.map(({ itemId }) => itemId),
    );
    assert.deepEqual(titles(), ["Daydreaming", "Airbag", "Creep", "Airbag", "Bloom"]);
    restorePlaylistItems(db, removal, 1003);
    assert.equal(selectPlaylistEntries(db, playlistId).length, 5);
  });
});

test("Undo restores distinct original entries of a repeated song without creating new copies", () => {
  const original = selectPlaylistEntries(db, playlistId);
  const removal = removePlaylistItems(
    db,
    playlistId,
    original
      .filter((e) => e.source === "library" && e.track.title === "Airbag")
      .map((e) => e.itemId),
    1000,
  );
  restorePlaylistItems(db, removal, 1001);
  assert.deepEqual(
    selectPlaylistEntries(db, playlistId).map((e) => e.itemId),
    original.map((e) => e.itemId),
  );
});

test("Undo does not duplicate a song re-added while the toast shows or resurrect a deleted playlist", () => {
  const item = selectPlaylistEntries(db, playlistId)[0]!;
  const removal = removePlaylistItems(db, playlistId, [item.itemId], 1000);
  addToPlaylist(db, playlistId, [library("Daydreaming")], 1001);
  restorePlaylistItems(db, removal, 1002);
  assert.deepEqual(titles(), ["Airbag", "Creep", "Airbag", "Daydreaming"]);
  deletePlaylist(db, playlistId, 1003);
  restorePlaylistItems(db, removal, 1004);
  assert.equal(selectPlaylist(db, playlistId), null);
});

test("Undo persists streamed and unsearched entries with their original entry identities", () => {
  const pending: PlaylistSong = {
    source: "unsearched",
    song: {
      title: "Pending",
      artists: ["Radiohead"],
      album: null,
      durationMs: null,
      artworkUrl: null,
    },
  };
  addToPlaylist(db, playlistId, [stream(yt("radio")), pending], 900);
  const original = selectPlaylistEntries(db, playlistId).slice(-2);
  const removal = removePlaylistItems(
    db,
    playlistId,
    original.map((e) => e.itemId),
    1000,
  );
  assert.equal(selectPlaylist(db, playlistId)?.items.length, 4);
  restorePlaylistItems(db, removal, 1001);
  assert.deepEqual(selectPlaylist(db, playlistId)?.items.slice(-2), original);
});

test("Graveyard keeps the latest manual removal per absent song, and undo clears it", () => {
  replacePlaylistSongs(
    db,
    playlistId,
    [library("Airbag"), stream(yt("x")), unavailable("Lost")],
    100,
  );
  assert.deepEqual(selectPlaylistGraveyard(db, playlistId), []);
  const [airbag, online, lost] = selectPlaylistEntries(db, playlistId);
  const removal = removePlaylistItems(db, playlistId, [airbag!.itemId], 200);
  removePlaylistItems(db, playlistId, [online!.itemId, lost!.itemId], 300);
  assert.deepEqual(
    selectPlaylistGraveyard(db, playlistId).map((e) => [e.source, e.removedAt]),
    [
      ["stream", 300],
      ["unavailable", 300],
      ["library", 200],
    ],
  );
  restorePlaylistItems(db, removal, 400);
  assert.equal(selectPlaylistGraveyard(db, playlistId).length, 2);
  appendPlaylistSongs(db, playlistId, [stream(yt("x"))], 500);
  assert.equal(selectPlaylistGraveyard(db, playlistId).length, 1);
  const added = selectPlaylistEntries(db, playlistId).find((e) => e.source === "stream")!;
  removePlaylistItems(db, playlistId, [added.itemId], 600);
  assert.deepEqual(
    selectPlaylistGraveyard(db, playlistId).map((e) => e.removedAt),
    [600, 300],
  );
});

test("a removed YT Music song leaves the Graveyard when its Library recording is added", () => {
  replacePlaylistSongs(db, playlistId, [stream(yt("airbag", { title: "Airbag" }))], 100);
  const item = selectPlaylistEntries(db, playlistId)[0]!;
  removePlaylistItems(db, playlistId, [item.itemId], 200);
  assert.equal(selectPlaylistGraveyard(db, playlistId).length, 1);
  assert.equal(selectPlaylistHasGraveyard(db, playlistId), true);
  appendPlaylistSongs(db, playlistId, [library("Airbag")], 300);
  db.update(schema.tracks)
    .set({ matchTitle: recordingMatchTitle("Airbag") })
    .where(eq(schema.tracks.id, ids["Airbag"]!))
    .run();
  assert.deepEqual(selectPlaylistGraveyard(db, playlistId), []);
  assert.equal(selectPlaylistHasGraveyard(db, playlistId), false);
});

describe("opening a playlist off the JS thread (#1452)", () => {
  /** Playlist [id] as the app opens it: read, worked out in steps, then its summary read. */
  const opened = async (id: number, scope?: "library" | "files") => {
    const reads = readConnections(async () => asyncReadClient(db));
    const read = await replayRead(
      reads,
      (d) => readPlaylistOpening(d, id, scope),
      () => 0,
    );
    const worked = await finishReplaySteps(playlistOpeningSteps(read.value), () => 0);
    return (
      await replayRead(
        reads,
        (d) => finishPlaylistOpening(d, worked.value),
        () => 0,
      )
    ).value;
  };

  test("gives what selectPlaylist gives, in either scope", async () => {
    appendPlaylistSongs(
      db,
      playlistId,
      [
        stream(yt("a")),
        unavailable("Within"),
        stream(yt("b", { durationMs: null })),
        library("Bloom"),
      ],
      0,
    );
    // A collaborative entry, a stored song that can't be read, and a song with no file.
    db.run(sql`UPDATE playlist_items SET added_by = 'friend' WHERE track_id = ${ids["Creep"]!}`);
    db.insert(schema.playlistItems)
      .values({ playlistId, ytSong: "{", orderKey: "z", addedAt: 0, changedAt: 0 })
      .run();
    db.run(sql`UPDATE tracks SET path = NULL WHERE id = ${ids["Bloom"]!}`);
    for (const scope of ["library", "files"] as const)
      assert.deepEqual(
        await opened(playlistId, scope),
        selectPlaylist(db, playlistId, scope),
        scope,
      );
    assert.equal(await opened(newPlaylist("Empty")).then((detail) => detail?.items.length), 0);
    deletePlaylist(db, playlistId, 1);
    assert.equal(await opened(playlistId), null);
  });

  test("opening it again decodes only the stored songs that changed since (#2399)", async () => {
    appendPlaylistSongs(
      db,
      playlistId,
      ["a", "b", "c"].map((id) => stream(yt(id))),
      0,
    );
    await opened(playlistId);
    resetPlaylistWork();
    assert.deepEqual(await opened(playlistId), selectPlaylist(db, playlistId));
    resetPlaylistWork();
    await opened(playlistId);
    assert.equal(playlistWork().decoded.get(playlistId), undefined);
    db.run(
      sql`UPDATE playlist_items SET yt_song = ${writePlaylistYtSong(yt("b", { title: "Bee" }))}, changed_at = 5
          WHERE yt_song LIKE '%"videoId":"b"%'`,
    );
    const again = await opened(playlistId);
    assert.equal(playlistWork().decoded.get(playlistId), 1);
    assert.deepEqual(again, selectPlaylist(db, playlistId));
    assert.ok(again?.items.some((item) => item.source === "stream" && item.song.title === "Bee"));
  });

  test("reads each kind of row once however many entries, and works them out a few dozen rows a step", () => {
    const statements = () =>
      traceQueries(db, () => readPlaylistOpening(db, playlistId)).queries.length;
    const few = statements();
    appendPlaylistSongs(
      db,
      playlistId,
      Array.from({ length: 400 }, (_, n) => stream(yt(`v${n}`))),
      0,
    );
    assert.equal(statements(), few);
    const opening = readPlaylistOpening(db, playlistId);
    const steps = playlistOpeningSteps(opening);
    let count = 0;
    let step = steps.next();
    while (!step.done) {
      count++;
      step = steps.next();
    }
    // Never the whole playlist in one step, nor a step per row: a step's own cost outweighed a
    // row's (#2399), as it did a sort's comparison (#1579).
    assert.ok(count >= 404 / 64 && count <= (400 + 4 + 404 * 2) / 16, `${count} steps`);
    assert.equal(step.value?.items.length, 404);
  });
});

describe("selectPlaylistPresence", () => {
  const unsearchedSong = (title: string): PlaylistSong => ({
    source: "unsearched",
    song: {
      title,
      artists: ["Radiohead"],
      album: "OK Computer",
      durationMs: 180_000,
      artworkUrl: null,
    },
  });

  test("each live playlist's share of the songs, by the key adding skips by", () => {
    const other = newPlaylist("Road");
    const gone = newPlaylist("Gone");
    const lucky = stream(yt("a", { title: "Lucky" }));
    appendPlaylistSongs(db, other, [lucky, unsearchedSong("Exit Music"), library("Bloom")], 0);
    appendPlaylistSongs(db, gone, [library("Bloom")], 0);
    deletePlaylist(db, gone, 0);
    const subject = [
      library("Airbag"),
      library("Airbag"),
      library("Bloom"),
      // Another version of a held song is another song: a different video id.
      stream(yt("a", { title: "Lucky (Live)" })),
      stream(yt("z")),
      unsearchedSong("Exit Music"),
    ];
    const presence = selectPlaylistPresence(db, subject);
    assert.deepEqual(presence.get(playlistId), { present: 1, total: 5 });
    assert.deepEqual(presence.get(other), { present: 3, total: 5 });
    assert.equal(presence.has(gone), false);
  });

  test("a removed entry no longer counts", () => {
    const airbags = selectPlaylistEntries(db, playlistId)
      .filter((entry) => entry.source === "library" && entry.track.title === "Airbag")
      .map((entry) => entry.itemId);
    removePlaylistItems(db, playlistId, airbags, 0);
    assert.equal(selectPlaylistPresence(db, [library("Airbag")]).has(playlistId), false);
  });

  test("checks a large selection in batches, a few statements however many playlists", () => {
    for (let i = 0; i < 30; i += 1) {
      appendPlaylistSongs(db, newPlaylist(`Mix ${i}`), [library("Creep")], 0);
    }
    const subject = [
      ...Array.from({ length: 2_500 }, (_, i) => stream(yt(`v${i}`))),
      library("Creep"),
    ];
    const { result, queries } = traceQueries(db, () => selectPlaylistPresence(db, subject));
    assert.equal(result.size, 31);
    assert.deepEqual(result.get(playlistId), { present: 1, total: 2_501 });
    assert.ok(queries.length <= 6, `${queries.length} statements`);
    const plans = queries.map((query) => query.plan.join("; ")).join("; ");
    assert.doesNotMatch(plans, /SCAN playlist_items\b/);
  });

  test("counts Library songs where they're stored: a row per playlist, not per entry", () => {
    const songs = [library("Airbag"), library("Bloom"), library("Creep")];
    for (let i = 0; i < 20; i += 1) {
      const mix = newPlaylist(`Mix ${i}`);
      // Each held twice: an entry the database counts once.
      appendPlaylistSongs(db, mix, [...songs, ...songs], 0);
    }
    const counter = countStatements(db);
    const presence = selectPlaylistPresence(db, songs);
    counter.stop();
    assert.equal(presence.size, 21);
    assert.ok(
      [...presence.values()].every((p) => p.total === 3 && p.present >= 1),
      "every playlist counted",
    );
    assert.ok(counter.counted().rows <= 30, `${counter.counted().rows} rows read back`);
  });
});
