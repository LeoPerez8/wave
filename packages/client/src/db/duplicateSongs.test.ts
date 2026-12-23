/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  albumVersionDuplicates,
  duplicateMerge,
  normalizeTrack,
  replacementDuplicateFix,
  type PlayEvent,
  type YtAlbumSong,
} from "@wave/core";
import { and, eq, getTableColumns, inArray, is, sql } from "drizzle-orm";
import { SQLiteTable, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { syncCycle } from "../sync/syncCycle.ts";
import { testSyncService, type TestSyncService } from "../sync/testSyncService.ts";
import type { IndexedTrack } from "../types.ts";
import { creditSplits } from "./credits.ts";
import type { LibraryDatabase } from "./database.ts";
import { repairMergedDuplicates } from "./duplicateSongs.ts";
import { removeSongs } from "./missingSongs.ts";
import { listFavoriteEntries } from "./favoritesList.ts";
import { endPlay, homePlays, recordPlay, setFavorites } from "./playHistory.ts";
import { addToPlaylist, createPlaylist, selectPlaylist } from "./playlists.ts";
import {
  fixReplacementDuplicate,
  mergeDuplicateGroups,
  selectDuplicateCheckFiles,
  undoDuplicateMerges,
} from "./replacementDuplicates.ts";
import { pruneOrphans, saveBatch } from "./save.ts";
import * as schema from "./schema.ts";
import { songsOfTracks } from "./songs.ts";
import { starSongs } from "./stars.ts";
import { leaveKeys } from "./syncRows.ts";
import { migrateTestDatabase, openTestDatabase, type TestDatabase } from "./testDatabase.ts";
import { deleteTracksById } from "./tracks.ts";

const VIDEO = "Lucky (Official Video)";
const ALBUM = "Lucky";
const VIDEO_ID = "vidLUCKY001";

/** The video as it streams. */
const STREAM: YtAlbumSong = {
  videoId: VIDEO_ID,
  title: VIDEO,
  artists: ["Radiohead"],
  album: null,
  albumId: null,
  artworkUrl: null,
  durationMs: 275_000,
  explicit: false,
};

const file = (title: string, patch: { album?: string; videoId?: string; ms: number }) =>
  ({
    ...normalizeTrack({
      path: `/Music/${title}.m4a`,
      title,
      artist: "Radiohead",
      album: patch.album,
      durationMs: patch.ms,
    }),
    videoId: patch.videoId ?? null,
    sizeBytes: 5_000_000,
    modifiedAt: 0,
    sampleRate: 44_100,
    bitrateKbps: 128,
    artworkHash: null,
    hasLyrics: false,
    explicit: "unknown",
  }) satisfies IndexedTrack;

const videoFile = file(VIDEO, { ms: 275_000, videoId: VIDEO_ID });
const albumFile = file(ALBUM, { ms: 259_000, album: "OK Computer" });

let minted = 0;

/** A phone, signed in to [service] when it syncs. [through] opens it as an older Wave left it. */
const phone = async (service: TestSyncService = testSyncService(), through?: string) => {
  const db: TestDatabase = await openTestDatabase(through === undefined ? {} : { through });
  const splits = creditSplits();
  let clock = 1_000 + (minted += 1);
  const now = () => (clock += 1_000);
  const id = (title: string): number =>
    db
      .select({ id: schema.tracks.id })
      .from(schema.tracks)
      .where(eq(schema.tracks.title, title))
      .get()!.id;
  const checked = (title: string) =>
    selectDuplicateCheckFiles(db).find((song) => song.title === title)!;
  return {
    db,
    splits,
    now,
    id,
    checked,
    save: (...files: IndexedTrack[]) => saveBatch(db, splits, files, [], [], now()),
    star: (title: string, on = true) => setFavorites(db, [id(title)], on, now()),
    play: (trackId: string, streamed?: YtAlbumSong) => {
      const play: PlayEvent = {
        trackId,
        context: null,
        startedAt: now(),
        listenedMs: 200_000,
        durationMs: 200_000,
        endReason: "completed",
        counted: true,
        source: "phone",
      };
      // Ended, so it goes to the account.
      endPlay(db, recordPlay(db, play, false, streamed), play);
    },
    /** The automatic check, as `checkDuplicateFiles` runs it on complete files. */
    check: () => {
      const pairs = albumVersionDuplicates(selectDuplicateCheckFiles(db), []);
      for (const pair of pairs) {
        const fix = replacementDuplicateFix(
          pair,
          { old: pair.old.durationMs, new: pair.new.durationMs },
          "albumVersion",
        );
        assert.equal(fix.kind, "fix");
        if (fix.kind === "fix") assert.equal(fixReplacementDuplicate(db, splits, fix, now()), true);
      }
      return pairs.length;
    },
    sync: () =>
      syncCycle({
        db,
        splits,
        transport: service,
        preferences: { value: () => null, apply: () => {} },
        account: "ana@example.com",
        now,
        songsChanged: true,
        wait: async () => {},
      }),
  };
};

type Phone = Awaited<ReturnType<typeof phone>>;

/** Each favorite listed, by title, with when it was starred. */
const favorites = ({ db }: Phone) =>
  db
    .all<{ title: string; at: number }>(
      sql`SELECT s.title AS "title", st.added_at AS "at" FROM song_stars AS st
        JOIN songs AS s ON s.id = st.song_id WHERE NOT st.deleted ORDER BY s.title`,
    )
    .map(({ title, at }) => [title, at] as const);

const favoriteTitles = (on: Phone) => {
  assert.equal(listFavoriteEntries(on.db).length, favorites(on).length);
  return favorites(on).map(([title]) => title);
};

/** Every song with plays, and how many. */
const played = ({ db }: Phone) =>
  db
    .all<{ title: string; plays: number }>(
      sql`SELECT s.title AS "title", count(*) AS "plays" FROM play_events AS p
        JOIN songs AS s ON s.id = p.song_id GROUP BY s.id ORDER BY s.title`,
    )
    .map(({ title, plays }) => [title, plays] as const);

/** Both songs' rows whole: what an undo gives back. */
const everything = ({ db }: Phone) => ({
  songs: db.select().from(schema.songs).orderBy(schema.songs.id).all(),
  artists: db.all(sql`SELECT * FROM song_artists ORDER BY song_id, position`),
  aliases: db.all(sql`SELECT * FROM song_aliases ORDER BY song_id, alias`),
  files: db.all(sql`SELECT * FROM song_files ORDER BY track_id`),
  stars: db.all(sql`SELECT song_id, added_at, deleted, sync_id FROM song_stars ORDER BY song_id`),
  plays: db.all(sql`SELECT id, track_id, video_id, song_id FROM play_events ORDER BY id`),
  entries: db.all(
    sql`SELECT id, playlist_id, track_id, yt_song, match_title, song_id, order_key, added_at,
      deleted, removed_at FROM playlist_items ORDER BY id`,
  ),
  totals: db.all(sql`SELECT * FROM song_totals ORDER BY song_id`),
});

/** The video starred, streamed twice and played once as a file, in two playlists; then its album's song. */
const videoThenAlbum = (on: Phone) => {
  on.play(`yt:${VIDEO_ID}`, STREAM);
  on.play(`yt:${VIDEO_ID}`, STREAM);
  on.save(videoFile);
  on.star(VIDEO);
  on.play(String(on.id(VIDEO)));
  const both = createPlaylist(
    on.db,
    "Both",
    [{ source: "library", trackId: on.id(VIDEO) }],
    on.now(),
  ).playlistId;
  createPlaylist(on.db, "Mine", [{ source: "library", trackId: on.id(VIDEO) }], on.now());
  on.save(albumFile);
  addToPlaylist(on.db, both, [{ source: "library", trackId: on.id(ALBUM) }], on.now());
};

type Playlist = "Both" | "Mine";

/** The entries of [playlist], by name: its number differs between phones. */
const entriesOf = ({ db }: Phone, playlist: Playlist) => {
  const { id } = db
    .select({ id: schema.playlists.id })
    .from(schema.playlists)
    .where(eq(schema.playlists.name, playlist))
    .get()!;
  return selectPlaylist(db, id)!.items;
};

const titlesIn = (on: Phone, playlist: Playlist) =>
  entriesOf(on, playlist).map((item) =>
    item.source === "library" ? item.track.title : `not a file: ${item.source}`,
  );

describe("the duplicate check merges a music video into its album's song", () => {
  test("one favorite with its date, every play and one entry a playlist", async () => {
    const on = await phone();
    videoThenAlbum(on);
    const [, at] = favorites(on)[0]!;
    assert.equal(on.check(), 1);
    assert.deepEqual(favorites(on), [[ALBUM, at]]);
    assert.equal(listFavoriteEntries(on.db).length, 1);
    assert.deepEqual(played(on), [[ALBUM, 3]]);
    assert.equal(homePlays(on.db).mostPlayed.length, 1);
    assert.deepEqual(titlesIn(on, "Both"), [ALBUM]);
    assert.deepEqual(titlesIn(on, "Mine"), [ALBUM]);
    // It shows its own album, not the video's.
    assert.deepEqual(
      on.db.select({ key: schema.songs.albumKey }).from(schema.songs).all(),
      on.db
        .select({ key: schema.albums.key })
        .from(schema.albums)
        .where(eq(schema.albums.title, "OK Computer"))
        .all(),
    );
    // The video streamed again is the same song.
    on.play(`yt:${VIDEO_ID}`, STREAM);
    assert.deepEqual(played(on), [[ALBUM, 4]]);
    on.star(ALBUM, false);
    assert.deepEqual(favorites(on), []);
  });

  test("both starred: the earlier date stays, whichever song had it", async () => {
    for (const first of [VIDEO, ALBUM]) {
      const on = await phone();
      on.save(videoFile, albumFile);
      on.star(first);
      const [[, at]] = favorites(on) as [readonly [string, number]];
      on.star(first === VIDEO ? ALBUM : VIDEO);
      on.check();
      assert.deepEqual(favorites(on), [[ALBUM, at]]);
    }
  });

  test("streamed plays alone still join, the file having no history", async () => {
    const on = await phone();
    on.play(`yt:${VIDEO_ID}`, STREAM);
    on.save(videoFile, albumFile);
    on.check();
    assert.deepEqual(played(on), [[ALBUM, 1]]);
  });

  test("unstarring the video long ago doesn't unstar the album's song", async () => {
    const on = await phone();
    on.save(videoFile, albumFile);
    on.star(ALBUM);
    on.star(VIDEO);
    on.star(VIDEO, false);
    on.check();
    assert.deepEqual(favoriteTitles(on), [ALBUM]);
  });
});

/** Library Health's merge of the video into the album's song. */
const mergeByHand = (on: Phone) => {
  const copy = (title: string) => ({ ...on.checked(title), bitrateKbps: null, sizeBytes: 0 });
  const [keep, drop] = [copy(ALBUM), copy(VIDEO)];
  return mergeDuplicateGroups(
    on.db,
    [{ keep, drop: [{ copy: drop, merge: duplicateMerge(keep, drop) }] }],
    on.now(),
  );
};

describe("undoing a merge", () => {
  const cases: Record<string, (on: Phone) => void> = {
    "the video alone starred": () => {},
    "both starred": (on) => on.star(ALBUM),
    "the album's song unstarred before": (on) => {
      on.star(ALBUM);
      on.star(ALBUM, false);
    },
    "the video unstarred before": (on) => {
      on.star(ALBUM);
      on.star(VIDEO, false);
    },
  };
  for (const [name, arrange] of Object.entries(cases))
    test(`gives back both songs as they were: ${name}`, async () => {
      const on = await phone();
      videoThenAlbum(on);
      arrange(on);
      const before = everything(on);
      const live = favorites(on);
      const done = mergeByHand(on);
      assert.deepEqual(played(on), [[ALBUM, 3]]);
      assert.deepEqual(favoriteTitles(on), [ALBUM]);
      undoDuplicateMerges(on.db, done.moved, on.now());
      const after = everything(on);
      assert.deepEqual(favorites(on), live);
      // A star the merge gave and the undo took leaves its tombstone, for the account.
      const had = new Set(before.stars.map((star) => (star as { song_id: number }).song_id));
      assert.deepEqual(
        {
          ...after,
          stars: after.stars.filter((star) => had.has((star as { song_id: number }).song_id)),
        },
        before,
      );
    });

  test("the account and the other phone get both songs back too", async () => {
    const service = testSyncService();
    const [a, b] = [await phone(service), await phone(service)];
    videoThenAlbum(a);
    for (const on of [a, b, a, b]) await on.sync();
    assert.deepEqual(titlesIn(b, "Both"), [VIDEO, ALBUM]);
    const before = favorites(b);
    const plays = played(b);
    const done = mergeByHand(a);
    // Synced while Android asks: the other phone hears of the merge, then of its undo.
    await a.sync();
    await b.sync();
    assert.deepEqual(favoriteTitles(b), [ALBUM]);
    undoDuplicateMerges(a.db, done.moved, a.now());
    for (const on of [a, b, a, b]) await on.sync();
    assert.deepEqual(favorites(a), before);
    assert.deepEqual(favorites(b), before);
    assert.deepEqual(played(b), plays);
    for (const on of [a, b]) {
      assert.deepEqual(titlesIn(on, "Both"), [VIDEO, ALBUM]);
      assert.deepEqual(titlesIn(on, "Mine"), [VIDEO]);
    }
  });
});

/**
 * The merge as Wave made it before #2650: the plays, star and entries moved by Track, and the
 * video's song left behind, starred.
 */
const mergeAsBefore = (on: Phone) => {
  const [keep, drop] = [on.checked(ALBUM), on.checked(VIDEO)];
  const now = on.now();
  const { playEvents, playlistItems, songStars, tracks } = schema;
  on.db.transaction((tx: LibraryDatabase) => {
    if (drop.favorite && !keep.favorite) {
      const [gone] = songsOfTracks(tx, [drop.id]);
      const { addedAt } = tx.select().from(songStars).where(eq(songStars.songId, gone!)).get()!;
      starSongs(tx, songsOfTracks(tx, [keep.id]), true, now, addedAt);
    }
    tx.update(playEvents).set({ trackId: keep.id }).where(eq(playEvents.trackId, drop.id)).run();
    const kept = new Set(keep.playlists);
    for (const playlist of drop.playlists)
      tx.update(playlistItems)
        .set({
          trackId: keep.id,
          deleted: kept.has(playlist),
          changedAt: now,
          pushed: false,
        })
        .where(
          and(eq(playlistItems.trackId, drop.id), inArray(playlistItems.playlistId, [playlist])),
        )
        .run();
    const { recordingKey } = tx.select().from(tracks).where(eq(tracks.id, drop.id)).get()!;
    leaveKeys(tx, [{ trackId: drop.id, recordingKey: recordingKey! }], { removed: true, now });
    deleteTracksById(tx, [drop.id]);
    pruneOrphans(tx, on.splits);
  });
};

describe("the repair of songs earlier merges left apart", () => {
  test("the update joins the ghost: one favorite with its date, every play", async () => {
    const on = await phone(undefined, "0097_deleted_genre_copies");
    videoThenAlbum(on);
    const [, at] = favorites(on)[0]!;
    mergeAsBefore(on);
    assert.deepEqual(favoriteTitles(on), [ALBUM, VIDEO]);
    assert.deepEqual(played(on), [
      [ALBUM, 1],
      [VIDEO, 2],
    ]);
    await migrateTestDatabase(on.db);
    assert.deepEqual(favorites(on), [[ALBUM, at]]);
    assert.deepEqual(played(on), [[ALBUM, 3]]);
    const once = everything(on);
    assert.equal(repairMergedDuplicates(on.db), 0);
    assert.deepEqual(everything(on), once);
  });

  test("the listener's later choice on the kept song holds", async () => {
    const on = await phone();
    videoThenAlbum(on);
    mergeAsBefore(on);
    // Unstarred after the merge: the ghost stayed in Favorites.
    on.star(ALBUM, false);
    assert.equal(repairMergedDuplicates(on.db), 1);
    assert.deepEqual(favorites(on), []);
  });

  test("the ghost unstarred by hand doesn't unstar the song", async () => {
    const on = await phone();
    videoThenAlbum(on);
    mergeAsBefore(on);
    const ghost = on.db.all<{ id: number }>(
      sql`SELECT id AS "id" FROM songs WHERE title = ${VIDEO}`,
    )[0]!.id;
    starSongs(on.db, [ghost], false, on.now());
    assert.equal(repairMergedDuplicates(on.db), 1);
    assert.deepEqual(favoriteTitles(on), [ALBUM]);
  });

  test("a video starred on its own stays, deleted or never downloaded", async () => {
    // Each beside its album's song, starred too: alike, but no merge left a trace.
    for (const arrange of [
      (on: Phone) => {
        on.save(videoFile, albumFile);
        // Starred in one go, so with one date.
        setFavorites(on.db, [on.id(VIDEO), on.id(ALBUM)], true, on.now());
        on.play(String(on.id(VIDEO)));
        on.play(String(on.id(ALBUM)));
        removeSongs(on.db, on.splits, [on.id(VIDEO)], on.now());
      },
      (on: Phone) => {
        on.play(`yt:${VIDEO_ID}`, STREAM);
        on.save(albumFile);
        on.star(ALBUM);
        setFavoriteStream(on);
      },
    ]) {
      const service = testSyncService();
      const on = await phone(service);
      arrange(on);
      await on.sync();
      const before = everything(on);
      assert.deepEqual(favoriteTitles(on), [ALBUM, VIDEO]);
      assert.equal(repairMergedDuplicates(on.db), 0);
      assert.deepEqual(everything(on), before);
    }
  });

  test("a trace alone isn't enough: a song that isn't the kept one's recording stays", async () => {
    const on = await phone();
    on.save(videoFile, file("Airbag", { ms: 284_000, album: "OK Computer" }));
    on.star(VIDEO);
    on.play(String(on.id(VIDEO)));
    on.db
      .update(schema.playEvents)
      .set({ trackId: on.id("Airbag") })
      .run();
    deleteTracksById(on.db, [on.id(VIDEO)]);
    assert.equal(repairMergedDuplicates(on.db), 0);
    assert.deepEqual(favoriteTitles(on), [VIDEO]);
  });
});

/**
 * Runs [run] with a column in every table of the live schema that the database lacks, as a
 * migration after this one would leave a phone upgrading past both.
 */
const withLaterColumns = (run: () => void): void => {
  const { later } = getTableColumns(sqliteTable("later", { later: text("later_column") }));
  const columns = (Object.values(schema) as unknown[]).flatMap((each) =>
    is(each, SQLiteTable) ? [getTableColumns(each) as Record<string, unknown>] : [],
  );
  for (const each of columns) each["later"] = later;
  try {
    run();
  } finally {
    for (const each of columns) delete each["later"];
  }
};

describe("the repair as a migration's step, on a schema that has grown since", () => {
  test("names only the columns it has, whatever each song's star is", async () => {
    const ghostOf = (on: Phone) =>
      on.db.all<{ id: number }>(sql`SELECT id AS "id" FROM songs WHERE title = ${VIDEO}`)[0]!.id;
    const cases: { arrange: (on: Phone) => void; left: string[] }[] = [
      { arrange: () => {}, left: [ALBUM] },
      { arrange: (on) => on.star(ALBUM, false), left: [] },
      { arrange: (on) => starSongs(on.db, [ghostOf(on)], false, on.now()), left: [ALBUM] },
      {
        // The video's stream in a playlist: once joined, its entry plays the kept file.
        arrange: (on) => {
          const song = { source: "stream" as const, song: STREAM };
          createPlaylist(on.db, "Streams", [song], on.now());
        },
        left: [ALBUM],
      },
    ];
    for (const { arrange, left } of cases) {
      const on = await phone();
      videoThenAlbum(on);
      // On the account, so the ids the stars leave go as removals.
      await on.sync();
      mergeAsBefore(on);
      arrange(on);
      withLaterColumns(() => {
        assert.throws(() => on.db.select().from(schema.songStars).all(), "the schema has grown");
        assert.equal(repairMergedDuplicates(on.db), 1);
      });
      assert.deepEqual(favoriteTitles(on), left);
      assert.deepEqual(played(on), [[ALBUM, 3]]);
      assert.equal(on.db.select().from(schema.syncRemovals).all().length, 1);
      assert.deepEqual(
        on.db.all(sql`SELECT 1 FROM playlist_items WHERE track_id IS NULL AND NOT deleted`),
        [],
      );
    }
  });
});

/** Stars the video as it streams, with no file. */
const setFavoriteStream = (on: Phone) => {
  const song = on.db.all<{ id: number }>(
    sql`SELECT song_id AS "id" FROM song_aliases WHERE alias = ${`v:${VIDEO_ID}`}`,
  )[0]!.id;
  starSongs(on.db, [song], true, on.now());
};

describe("two phones on one account", () => {
  const settled = async (a: Phone, b: Phone, service: TestSyncService) => {
    for (const on of [a, b, a, b]) await on.sync();
    const rows = JSON.stringify(service.rows());
    for (const on of [a, b]) await on.sync();
    assert.equal(JSON.stringify(service.rows()), rows, "the phones keep changing the account");
    return service.rows().favorites.filter((row) => !row.deleted);
  };

  test("a merge on one is one song on both", async () => {
    const service = testSyncService();
    const [a, b] = [await phone(service), await phone(service)];
    videoThenAlbum(a);
    const [, at] = favorites(a)[0]!;
    await a.sync();
    await b.sync();
    a.check();
    assert.equal((await settled(a, b, service)).length, 1);
    for (const on of [a, b]) {
      assert.deepEqual(favorites(on), [[ALBUM, at]]);
      assert.equal(listFavoriteEntries(on.db).length, 1);
      assert.deepEqual(played(on), [[ALBUM, 3]]);
      assert.deepEqual(titlesIn(on, "Both"), [ALBUM]);
      assert.deepEqual(titlesIn(on, "Mine"), [ALBUM]);
    }
    b.star(ALBUM, false);
    assert.equal((await settled(b, a, service)).length, 0);
    assert.deepEqual([favorites(a), favorites(b)], [[], []]);
  });

  test("a playlist holding both keeps the entry added first, in its place, on both", async () => {
    const service = testSyncService();
    const [a, b] = [await phone(service), await phone(service)];
    videoThenAlbum(a);
    const [first] = entriesOf(a, "Both");
    for (const on of [a, b, a, b]) await on.sync();
    a.check();
    await settled(a, b, service);
    assert.equal(entriesOf(a, "Both")[0]!.itemId, first!.itemId);
    for (const on of [a, b]) assert.deepEqual(titlesIn(on, "Both"), [ALBUM]);
  });

  for (const repairing of ["one", "both"] as const)
    test(`a repair on ${repairing} is one song on both`, async () => {
      const service = testSyncService();
      const [a, b] = [await phone(service), await phone(service)];
      videoThenAlbum(a);
      const [, at] = favorites(a)[0]!;
      await a.sync();
      await b.sync();
      mergeAsBefore(a);
      await settled(a, b, service);
      assert.deepEqual(favoriteTitles(b), [ALBUM, VIDEO]);
      assert.equal(repairMergedDuplicates(a.db, a.now()), 1);
      if (repairing === "both") assert.equal(repairMergedDuplicates(b.db, b.now()), 1);
      assert.equal((await settled(a, b, service)).length, 1);
      for (const on of [a, b]) {
        assert.deepEqual(favorites(on), [[ALBUM, at]]);
        assert.deepEqual(played(on), [[ALBUM, 3]]);
      }
    });

  test("deleting the video on one leaves both songs on both", async () => {
    const service = testSyncService();
    const [a, b] = [await phone(service), await phone(service)];
    a.save(videoFile, albumFile);
    setFavorites(a.db, [a.id(VIDEO), a.id(ALBUM)], true, a.now());
    a.play(String(a.id(VIDEO)));
    await a.sync();
    await b.sync();
    removeSongs(a.db, a.splits, [a.id(VIDEO)], a.now());
    await settled(a, b, service);
    for (const on of [a, b]) {
      assert.equal(repairMergedDuplicates(on.db), 0);
      assert.deepEqual(favoriteTitles(on), [ALBUM, VIDEO]);
    }
  });
});
