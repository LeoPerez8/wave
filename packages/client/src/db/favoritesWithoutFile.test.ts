/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import {
  EMPTY_SYNC_TABLES,
  normalizeTrack,
  writePlaylistEntrySong,
  ytFavoriteWithoutFile,
  type YtSong,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { IndexedTrack } from "../types.ts";
import { creditSplits } from "./credits.ts";
import {
  addFavoritesWithoutFile,
  removeFavoritesWithoutFile,
  selectFavoriteWithoutFile,
  selectFavoritesWithoutFile,
} from "./favoritesWithoutFile.ts";
import { removeSongs } from "./missingSongs.ts";
import { listFavorites, selectFavoriteTrackIds, setFavorites } from "./playHistory.ts";
import { saveBatch } from "./save.ts";
import { applyPulledPage, applyPulledPageSteps, markPushed, selectUnpushed } from "./syncRows.ts";
import { migrateTestDatabase, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

const ytSong = (videoId: string, title: string, durationMs: number): YtSong => ({
  videoId,
  title,
  artists: ["Daft Punk"],
  album: "Random Access Memories",
  durationMs,
  artworkUrl: "https://lh3.googleusercontent.com/cover",
  explicit: false,
});

const crush = ytSong("crush", "Instant Crush", 337_000);
const touch = ytSong("touch", "Touch", 498_000);

const file = (title: string, durationMs: number, videoId: string | null = null): IndexedTrack => ({
  ...normalizeTrack({
    path: `/Music/Daft Punk/${title}.m4a`,
    title,
    artist: "Daft Punk",
    album: "Random Access Memories",
    durationMs,
  }),
  sizeBytes: 1_000,
  modifiedAt: 0,
  sampleRate: null,
  bitrateKbps: null,
  artworkHash: null,
  hasLyrics: false,
  explicit: "unknown",
  videoId,
});

const save = (tracks: readonly IndexedTrack[], into: TestDatabase = db) =>
  saveBatch(into, creditSplits(), tracks, [], [], 1_000);

/** The Library's favorites as Favorites lists them: title and star date. */
const libraryFavorites = (from: TestDatabase = db) =>
  listFavorites(from).map((row) => ({ title: row.title, starredAt: row.starredAt }));

const star = (songs: readonly YtSong[], now: number, into: TestDatabase = db) =>
  addFavoritesWithoutFile(into, songs.map(ytFavoriteWithoutFile), now);

describe("favorites without a file", () => {
  test("a YT Music song starred is listed with its song, star date and id, newest first", () => {
    star([crush], 100);
    star([touch], 200);
    assert.deepEqual(selectFavoritesWithoutFile(db), [
      {
        id: "yt:touch",
        song: { source: "stream", song: { ...touch, albumId: null } },
        addedAt: 200,
      },
      {
        id: "yt:crush",
        song: { source: "stream", song: { ...crush, albumId: null } },
        addedAt: 100,
      },
    ]);
    assert.deepEqual(selectFavoriteWithoutFile(db, "yt:crush")?.addedAt, 100);
    assert.equal(selectFavoriteWithoutFile(db, "yt:nothing"), null);
  });

  test("starring it again keeps its star date and takes the song as now listed", () => {
    star([crush], 100);
    star([{ ...crush, title: "Instant Crush (feat. Julian Casablancas)" }], 500);
    const [kept] = selectFavoritesWithoutFile(db);
    assert.equal(kept?.addedAt, 100);
    assert.equal(kept?.song.song.title, "Instant Crush (feat. Julian Casablancas)");
  });

  test("unstarring takes it out of the list, and starring again brings it back at the new date", () => {
    star([crush, touch], 100);
    removeFavoritesWithoutFile(db, ["yt:crush"], 300);
    assert.deepEqual(
      selectFavoritesWithoutFile(db).map((favorite) => favorite.id),
      ["yt:touch"],
    );
    assert.equal(selectFavoriteWithoutFile(db, "yt:crush"), null);
    star([crush], 400);
    assert.equal(selectFavoriteWithoutFile(db, "yt:crush")?.addedAt, 400);
  });

  test("a song starred and unstarred waits to go up to the Wave account, the removal as a tombstone", () => {
    star([crush, touch], 100);
    removeFavoritesWithoutFile(db, ["yt:crush"], 300);
    const { favorites } = selectUnpushed(db, 100, () => null).rows;
    assert.deepEqual(
      favorites.map((row) => ({
        id: row.id,
        deleted: row.deleted,
        changedAt: row.changedAt,
        ytSong: row.deleted ? undefined : row.ytSong,
      })),
      [
        { id: "yt:crush", deleted: true, changedAt: 300, ytSong: undefined },
        {
          id: "yt:touch",
          deleted: false,
          changedAt: 100,
          // As a playlist entry keeps the song.
          ytSong: writePlaylistEntrySong({ source: "stream", song: touch }),
        },
      ],
    );
  });
});

describe("a starred song without a file meeting its file", () => {
  test("a download of its video is the starred song, with its star date", () => {
    star([crush], 100);
    const { starred } = save([file("Instant Crush (feat. Julian Casablancas)", 338_500, "crush")]);
    assert.equal(starred.length, 1);
    assert.deepEqual(selectFavoriteTrackIds(db), starred);
    assert.deepEqual(libraryFavorites(), [
      { title: "Instant Crush (feat. Julian Casablancas)", starredAt: 100 },
    ]);
    assert.deepEqual(selectFavoritesWithoutFile(db), []);
  });

  test("its star goes up again under the file's recording key, and the video's goes", () => {
    star([crush], 100);
    const pushed = selectUnpushed(db, 100, () => null);
    assert.deepEqual(
      pushed.rows.favorites.map((row) => row.id),
      ["yt:crush"],
    );
    markPushed(db, [...pushed.marks.values()].flat());
    save([file("Instant Crush", 337_000, "crush")]);
    const { favorites } = selectUnpushed(db, 100, () => null).rows;
    assert.deepEqual(
      favorites.map((row) => ({
        library: !row.id.startsWith("yt:"),
        deleted: row.deleted,
        addedAt: row.deleted ? null : row.addedAt,
        // The song goes with it, for a phone without the file to find (by its video).
        video: row.deleted || row.ytSong == null ? undefined : JSON.parse(row.ytSong).videoId,
      })),
      [
        { library: true, deleted: false, addedAt: 100, video: "crush" },
        { library: false, deleted: true, addedAt: null, video: undefined },
      ].sort((a, b) => Number(b.library) - Number(a.library)),
    );
  });

  test("a scan finding a file of its recording stars it, in a scan's batch too", () => {
    star([crush], 100);
    const { starred } = saveBatch(db, creditSplits(), [file("Instant Crush", 337_000)], [], [], 0, {
      linkEntries: false,
    });
    assert.deepEqual(selectFavoriteTrackIds(db), starred);
    assert.equal(starred.length, 1);
  });

  test("a song that isn't one stars nothing, and the starred song without a file stays", () => {
    star([crush], 100);
    assert.deepEqual(save([file("Touch", 498_000)]).starred, []);
    assert.deepEqual(selectFavoriteTrackIds(db), []);
    assert.equal(selectFavoritesWithoutFile(db).length, 1);
    assert.equal(save([file("Instant Crush", 337_000)]).starred.length, 1);
  });

  test("a star taken off by hand stays off when the file is saved again", () => {
    star([crush], 100);
    const { starred } = save([file("Instant Crush", 337_000, "crush")]);
    setFavorites(db, starred, false, 2_000);
    assert.deepEqual(save([file("Instant Crush", 337_000, "crush")]).starred, []);
    assert.deepEqual(selectFavoriteTrackIds(db), []);
  });

  test("one unstarred before its file arrives stars nothing when it does", () => {
    star([crush, touch], 100);
    removeFavoritesWithoutFile(db, ["yt:crush"], 200);
    assert.deepEqual(save([file("Instant Crush", 337_000, "crush")]).starred, []);
    assert.deepEqual(selectFavoriteTrackIds(db), []);
  });

  test("a Library song starred already keeps its own star date", () => {
    const { trackIds: tracks } = save([file("Instant Crush", 337_000)]);
    setFavorites(db, tracks, true, 50);
    star([crush], 100);
    assert.deepEqual(save([file("Instant Crush", 337_000, "crush")]).starred, tracks);
    assert.deepEqual(libraryFavorites(), [{ title: "Instant Crush", starredAt: 50 }]);
    assert.deepEqual(selectFavoritesWithoutFile(db), []);
  });
});

describe("a star pulled from another phone", () => {
  const pull = (id: string, song: YtSong, into: TestDatabase = db) =>
    applyPulledPage(
      into,
      {
        ...EMPTY_SYNC_TABLES,
        favorites: [
          {
            id,
            changedAt: 100,
            phoneId: "other",
            deleted: false,
            addedAt: 100,
            ytSong: writePlaylistEntrySong({ source: "stream", song }),
          },
        ],
        cursor: "c",
        more: false,
      },
      new Map(),
      1_000,
    );

  test("one streamed there stars this phone's scanned file of its recording", () => {
    save([file("Instant Crush", 337_000)]);
    assert.equal(pull("yt:crush", crush).favorites, true);
    assert.deepEqual(libraryFavorites(), [{ title: "Instant Crush", starredAt: 100 }]);
    assert.deepEqual(selectFavoritesWithoutFile(db), []);
  });

  test("one kept under a recording key stars this phone's file of its recording", () => {
    save([file("Instant Crush", 337_000)]);
    pull("instant crush|daft punk", crush);
    assert.deepEqual(libraryFavorites(), [{ title: "Instant Crush", starredAt: 100 }]);
    assert.deepEqual(selectFavoritesWithoutFile(db), []);
  });

  test("another take stays a starred song without a file", () => {
    save([file("Instant Crush (Live)", 410_000)]);
    pull("yt:crush", crush);
    assert.deepEqual(libraryFavorites(), []);
    assert.equal(selectFavoritesWithoutFile(db).length, 1);
  });

  test("in a page pulled in pieces, one from the first piece stars the file", () => {
    save([file("Instant Crush", 337_000)]);
    const others = Array.from({ length: 30 }, (_, i) =>
      ytSong(`other${i}`, `Other ${i}`, 200_000 + i),
    );
    const row = (song: YtSong, changedAt: number) => ({
      id: `yt:${song.videoId}`,
      changedAt,
      phoneId: "other",
      deleted: false,
      addedAt: 100,
      ytSong: writePlaylistEntrySong({ source: "stream", song }),
    });
    const changes: boolean[] = [];
    const steps = applyPulledPageSteps(
      db,
      {
        ...EMPTY_SYNC_TABLES,
        favorites: [row(crush, 100), ...others.map((song, i) => row(song, 101 + i))],
        cursor: "c",
        more: false,
      },
      1_000,
      (applied) => changes.push(applied.favorites),
    );
    for (let step = steps.next(); step.done !== true; step = steps.next());

    assert.ok(changes.length > 1, "the page went in more than one piece");
    assert.deepEqual(libraryFavorites(), [{ title: "Instant Crush", starredAt: 100 }]);
    assert.equal(selectFavoriteWithoutFile(db, "yt:crush"), null);
    assert.equal(selectFavoritesWithoutFile(db).length, 30);
  });
});

describe("migration 0075", () => {
  test("pending favorites become favorites without a file that wait to go up", async () => {
    const old = await openTestDatabase({ through: "0074_look_changes" });
    old.run(sql`INSERT INTO pending_favorites (video_id, title, artists, duration_ms, added_at)
      VALUES ('crush', 'Instant Crush', '["Daft Punk","Julian Casablancas"]', 337000, 100),
             ('touch', 'Touch', 'not json', NULL, 200)`);

    await migrateTestDatabase(old);

    assert.deepEqual(selectFavoritesWithoutFile(old), [
      {
        id: "yt:touch",
        song: {
          source: "stream",
          song: {
            videoId: "touch",
            title: "Touch",
            artists: [],
            album: null,
            albumId: null,
            durationMs: null,
            artworkUrl: null,
            explicit: false,
          },
        },
        addedAt: 200,
      },
      {
        id: "yt:crush",
        song: {
          source: "stream",
          song: {
            videoId: "crush",
            title: "Instant Crush",
            artists: ["Daft Punk", "Julian Casablancas"],
            album: null,
            albumId: null,
            durationMs: 337_000,
            artworkUrl: null,
            explicit: false,
          },
        },
        addedAt: 100,
      },
    ]);
    assert.deepEqual(
      selectUnpushed(old, 100, () => null)
        .rows.favorites.map((row) => row.id)
        .sort(),
      ["yt:crush", "yt:touch"],
    );
    // And they still meet their songs.
    assert.equal(save([file("Instant Crush", 337_000, "crush")], old).starred.length, 1);
  });
});

describe("a starred song whose file was deleted", () => {
  /** Instant Crush, downloaded from its video and starred at [now], pushed, then deleted. */
  const starredThenDeleted = (now: number) => {
    const { trackIds } = save([file("Instant Crush", 337_000, "crush")]);
    setFavorites(db, trackIds, true, now);
    const pushed = selectUnpushed(db, 100, () => null);
    markPushed(db, [...pushed.marks.values()].flat());
    removeSongs(db, creditSplits(), trackIds, now + 1);
    return pushed.rows.favorites[0]?.id ?? "";
  };

  test("stays starred, streaming its video, and goes up again under its key with the song", () => {
    const key = starredThenDeleted(100);
    assert.deepEqual(
      selectFavoritesWithoutFile(db).map((favorite) => ({
        id: favorite.id,
        source: favorite.song.source,
        addedAt: favorite.addedAt,
      })),
      [{ id: key, source: "stream", addedAt: 100 }],
    );
    const { favorites } = selectUnpushed(db, 100, () => null).rows;
    assert.deepEqual(
      favorites.map((row) => ({
        id: row.id,
        deleted: row.deleted,
        song: !row.deleted && row.ytSong !== null,
      })),
      [{ id: key, deleted: false, song: true }],
    );
  });

  test("unstarring its video unstars it, and the removal goes up under its key", () => {
    const key = starredThenDeleted(100);
    removeFavoritesWithoutFile(db, ["yt:crush"], 300);
    assert.deepEqual(selectFavoritesWithoutFile(db), []);
    const { favorites } = selectUnpushed(db, 100, () => null).rows;
    assert.deepEqual(
      favorites.map((row) => ({ id: row.id, deleted: row.deleted })),
      [{ id: key, deleted: true }],
    );
  });

  test("starring its video again adds no second favorite", () => {
    const key = starredThenDeleted(100);
    star([crush], 200);
    assert.deepEqual(
      selectFavoritesWithoutFile(db).map((favorite) => ({ id: favorite.id, at: favorite.addedAt })),
      [{ id: key, at: 100 }],
    );
  });
});

describe("a starred song without a file meeting a pulled dislike of its key", () => {
  const keep = (now: number) => {
    const { trackIds } = save([file("Instant Crush", 337_000, "crush")]);
    setFavorites(db, trackIds, true, now);
    const pushed = selectUnpushed(db, 100, () => null);
    markPushed(db, [...pushed.marks.values()].flat());
    removeSongs(db, creditSplits(), trackIds, now);
    return pushed.rows.favorites[0]?.id ?? "";
  };
  const pullDislike = (id: string, changedAt: number) =>
    applyPulledPage(
      db,
      {
        ...EMPTY_SYNC_TABLES,
        dislikes: [
          {
            id,
            changedAt,
            phoneId: "other",
            deleted: false,
            title: "Instant Crush",
            artists: JSON.stringify(["Daft Punk"]),
            durationMs: 337_000,
            dislikedAt: changedAt,
          },
        ],
        cursor: "c",
        more: false,
      },
      new Map(),
      changedAt,
    );
  const pendingDislike = () =>
    db.all<{ row: string }>(sql`SELECT row FROM sync_pending WHERE kind = 'dislikes'`);

  test("a later dislike unstars it, and the unstar goes up", () => {
    const key = keep(100);
    pullDislike(key, 5_000);
    assert.deepEqual(selectFavoritesWithoutFile(db), []);
    const { favorites } = selectUnpushed(db, 100, () => null).rows;
    assert.deepEqual(
      favorites.map((row) => ({ id: row.id, deleted: row.deleted })),
      [{ id: key, deleted: true }],
    );
  });

  test("an earlier dislike gives way: the star stays and the waiting dislike is removed", () => {
    const key = keep(300);
    pullDislike(key, 200);
    assert.deepEqual(
      selectFavoritesWithoutFile(db).map((favorite) => favorite.id),
      [key],
    );
    assert.deepEqual(
      pendingDislike().map(({ row }) => (JSON.parse(row) as { deleted: boolean }).deleted),
      [true],
    );
  });
});

describe("a star moving to a download's key, on another phone without the file", () => {
  const carry = (from: TestDatabase, to: TestDatabase) => {
    const pushed = selectUnpushed(from, 100, () => null);
    markPushed(from, [...pushed.marks.values()].flat());
    applyPulledPage(
      to,
      { ...EMPTY_SYNC_TABLES, favorites: pushed.rows.favorites, cursor: "c", more: false },
      new Map(),
      5_000,
    );
  };

  test("stays starred there, whichever row comes first", async () => {
    for (const reversed of [false, true]) {
      const phone = await openTestDatabase();
      const other = await openTestDatabase();
      star([crush], 100, phone);
      carry(phone, other);
      assert.equal(selectFavoritesWithoutFile(other).length, 1);
      save([file("Instant Crush", 337_000, "crush")], phone);
      const pushed = selectUnpushed(phone, 100, () => null);
      const rows = pushed.rows.favorites;
      applyPulledPage(
        other,
        {
          ...EMPTY_SYNC_TABLES,
          favorites: reversed ? rows.toReversed() : rows,
          cursor: "c",
          more: false,
        },
        new Map(),
        5_000,
      );
      assert.equal(selectFavoritesWithoutFile(other).length, 1, `reversed: ${reversed}`);
    }
  });
});
