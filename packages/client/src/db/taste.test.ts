/// <reference types="node" />
import {
  jamPlayContext,
  mixReplayContext,
  orbitPlayContext,
  tasteProfile,
  ytFavoriteWithoutFile,
  type PlayEvent,
  type YtAlbumSong,
} from "@wave/core";
import { eq } from "drizzle-orm";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { addFavoritesWithoutFile, removeFavoritesWithoutFile } from "./favoritesWithoutFile.ts";
import { recordPlay, setFavorites } from "./playHistory.ts";
import * as schema from "./schema.ts";
import { linkFileSongs } from "./songs.ts";
import { restoreStars } from "./stars.ts";
import { tasteHistory } from "./taste.ts";
import { tasteFavoritesPage, tasteFavoritesWithoutFile, tastePlaysPage } from "./tastePages.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

const play = (
  trackId: number,
  startedAt: number,
  overrides: Partial<PlayEvent> = {},
): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: 180_000,
  durationMs: 180_000,
  endReason: "completed",
  counted: true,
  source: "phone",
  ...overrides,
});

/** A taste history's play of three minutes of [trackId]. */
const at = (trackId: string, startedAt: number, endReason = "completed") => ({
  trackId,
  startedAt,
  listenedMs: 180_000,
  endReason,
});

describe("What the taste profile is derived from", () => {
  test("the plays of songs in the Library, with how long and how each ended", () => {
    const song = addTrack(db, { title: "Song" });
    recordPlay(db, play(song, 1_000));
    recordPlay(db, play(song, 2_000, { listenedMs: 4_000, endReason: "skipped", counted: false }));
    // A song gone from the Library has no artist or genre left to weigh.
    recordPlay(db, play(999, 3_000));
    assert.deepEqual(tasteHistory(db).plays, [
      { trackId: String(song), startedAt: 1_000, listenedMs: 180_000, endReason: "completed" },
      { trackId: String(song), startedAt: 2_000, listenedMs: 4_000, endReason: "skipped" },
    ]);
  });

  test("the starred songs, with when they were starred; not unstarred ones", () => {
    const starred = addTrack(db, { title: "Starred" });
    const unstarred = addTrack(db, { title: "Unstarred" });
    setFavorites(db, [starred, unstarred], true, 5_000);
    setFavorites(db, [unstarred], false, 6_000);
    assert.deepEqual(tasteHistory(db).favorites, [{ trackId: String(starred), starredAt: 5_000 }]);
  });

  test("the favorites without a file, by their video's queue id, with their artists", () => {
    const song = (videoId: string, title: string) => ({
      videoId,
      title,
      artists: ["Daft Punk", "Julian Casablancas"],
      album: null,
      durationMs: 337_000,
      artworkUrl: null,
      explicit: false,
    });
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(song("crush", "Instant Crush"))], 5_000);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(song("gone", "Gone"))], 5_500);
    removeFavoritesWithoutFile(db, ["yt:gone"], 6_000);
    assert.deepEqual(tasteHistory(db).favorites, [{ trackId: "yt:crush", starredAt: 5_000 }]);
    assert.deepEqual(tasteFavoritesWithoutFile(db), [
      { trackId: "yt:crush", starredAt: 5_000, artists: ["Daft Punk", "Julian Casablancas"] },
    ]);
  });

  test("an unstar undone leaves each favorite the weight it had", () => {
    const track = addTrack(db, { title: "Starred long ago" });
    const streamed = ytFavoriteWithoutFile({
      videoId: "crush",
      title: "Instant Crush",
      artists: ["Daft Punk"],
      album: null,
      durationMs: 337_000,
      artworkUrl: null,
      explicit: false,
    });
    setFavorites(db, [track], true, 5_000);
    addFavoritesWithoutFile(db, [streamed], 6_000);
    const read = () => [
      tasteHistory(db).favorites,
      tasteFavoritesPage(db, 0).rows,
      tasteFavoritesWithoutFile(db),
    ];
    const before = read();

    const { unstarred } = setFavorites(db, [track], false, 900_000);
    const removed = removeFavoritesWithoutFile(db, ["yt:crush"], 900_000);
    restoreStars(db, [...unstarred, ...removed], 901_000);

    assert.deepEqual(read(), before);
    assert.deepEqual(tasteFavoritesPage(db, 0).rows, [
      { trackId: String(track), starredAt: 5_000 },
    ]);
  });

  test("the songs downloaded from YouTube Music, by their file's date", () => {
    addTrack(db, { title: "Scanned", addedAt: 1_000 });
    const downloaded = addTrack(db, { title: "Downloaded", addedAt: 7_000 });
    const retagged = addTrack(db, { title: "Retagged", addedAt: 8_000 });
    const { tracks } = schema;
    db.update(tracks).set({ videoId: "v1" }).where(eq(tracks.id, downloaded)).run();
    // Its tags edited later: it still dates from when it came in.
    db.update(tracks)
      .set({ videoId: "v2", modifiedAt: 9_000 })
      .where(eq(tracks.id, retagged))
      .run();
    assert.deepEqual(tasteHistory(db).downloads, [
      { trackId: String(downloaded), downloadedAt: 7_000 },
      { trackId: String(retagged), downloadedAt: 8_000 },
    ]);
  });

  test("the plays of streamed songs, by their queue id until the Library has the song", () => {
    const airbag: YtAlbumSong = {
      videoId: "v-airbag",
      title: "Airbag",
      artists: ["Radiohead"],
      album: "OK Computer",
      durationMs: 284_000,
      artworkUrl: null,
      explicit: false,
      albumId: null,
    };
    const song = addTrack(db, { title: "Song" });
    recordPlay(db, play(song, 1_000));
    const streamed = { ...play(song, 2_000), trackId: "yt:v-airbag" };
    recordPlay(db, streamed, false, airbag);
    recordPlay(db, { ...streamed, startedAt: 3_000, endReason: "skipped" }, false, airbag);
    const plays = () => [tasteHistory(db).plays, tastePlaysPage(db, [-Number.MAX_VALUE, 0]).rows];
    for (const read of plays())
      assert.deepEqual(read, [
        at(String(song), 1_000),
        at("yt:v-airbag", 2_000),
        at("yt:v-airbag", 3_000, "skipped"),
      ]);
    // Downloaded, its streamed plays are the Library song's, as in every count.
    const downloaded = addTrack(db, { title: "Airbag" });
    db.update(schema.tracks)
      .set({ videoId: "v-airbag" })
      .where(eq(schema.tracks.id, downloaded))
      .run();
    // As the scan that saves the download links it: to the stream's song.
    linkFileSongs(db, [downloaded]);
    for (const read of plays())
      assert.deepEqual(read, [
        at(String(song), 1_000),
        at(String(downloaded), 2_000),
        at(String(downloaded), 3_000, "skipped"),
      ]);
  });

  test("a play of someone else's orbit says so, and the owner's taste leaves it out", () => {
    const own = addTrack(db, { title: "Own" });
    const theirs = addTrack(db, { title: "Theirs" });
    recordPlay(db, play(own, 1_000, { context: { kind: "album", id: "1" } }));
    recordPlay(db, play(theirs, 2_000, { context: orbitPlayContext("acc-marina") }));
    for (const plays of [tasteHistory(db).plays, tastePlaysPage(db, [-Number.MAX_VALUE, 0]).rows])
      assert.deepEqual(
        plays.map((play) => [play.trackId, play.context?.kind ?? null]),
        [
          [String(own), "album"],
          [String(theirs), "orbit"],
        ],
      );
    const songOf = (trackId: string) => ({ trackId, artists: [], genre: null, style: null });
    const songs = tasteProfile(tasteHistory(db), songOf, 3_000).songs;
    assert.equal(songs.has(String(own)), true);
    assert.equal(songs.has(String(theirs)), false);
  });

  test("a Jam or someone else's orbit played again from Recently played stays out of the owner's taste", () => {
    const own = addTrack(db, { title: "Own" });
    const jammed = addTrack(db, { title: "Jammed" });
    const theirs = addTrack(db, { title: "Theirs" });
    recordPlay(db, play(own, 1_000, { context: mixReplayContext({ kind: "dj", id: "7" }) }));
    recordPlay(
      db,
      play(jammed, 2_000, {
        context: mixReplayContext(jamPlayContext(["acc-marina", "acc-caio"])),
      }),
    );
    recordPlay(
      db,
      play(theirs, 3_000, { context: mixReplayContext(orbitPlayContext("acc-marina")) }),
    );
    const songOf = (trackId: string) => ({ trackId, artists: [], genre: null, style: null });
    const history = tasteHistory(db);
    for (const plays of [history.plays, tastePlaysPage(db, [-Number.MAX_VALUE, 0]).rows]) {
      const songs = tasteProfile({ ...history, plays }, songOf, 4_000).songs;
      assert.deepEqual([...songs.keys()], [String(own)]);
    }
  });
});
