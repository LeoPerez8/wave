import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  EMPTY_SYNC_TABLES,
  type FollowRelease,
  type PlayContext,
  type PlayEvent,
  type SyncPlayRow,
  type YtAlbumSong,
  statsWindow,
  type StatsWindow,
} from "@wave/core";
import { eq, inArray, sql } from "drizzle-orm";

import { graphPlayPage, graphPlays, graphPlaysAfter } from "./artistGraph.ts";
import { discoveryPlays } from "./discovery.ts";
import {
  selectFavoritePlays,
  selectLatestCountedPlays,
  withStreamedPlays,
} from "./favoritesList.ts";
import { followReleaseListening } from "./followReleases.ts";
import { latestPendingGenreStream, pendingGenreStreams } from "./genreClassifications.ts";
import {
  countedRecordings,
  keptCreditedPlayTotals,
  keptPlayedTotals,
  keptPlaylistPlays,
  keptSongPlayTotals,
  keptTotalsSettled,
  settleKeptTotals,
} from "./keptPlayTotals.ts";
import {
  listeningHistory,
  listeningHistoryAround,
  newerListeningHistory,
} from "./listeningHistory.ts";
import { madeForYouListening, oldestCountedPlayAt, throwbackPlays } from "./madeForYou.ts";
import {
  mixHistoryPage,
  mixPlayedRecordingKeys,
  mixPlayedRecordingKeysOf,
  mixPlayTotals,
  mixPlayTotalsOf,
  mixStreamedPlays,
} from "./mixInputs.ts";
import { selectKnownAmong, selectKnownVideos } from "./mixKnown.ts";
import {
  playedArtistFirstPlays,
  playedArtistSongs,
  playedArtistTotals,
  playedEntityTotals,
  recapPlays,
  streamedListeningTotals,
  summedPlayedTotals,
} from "./playedEntities.ts";
import {
  endPlay,
  homePlays,
  playedRecordingKeys,
  recentlyPlayedAlbumShelf,
  recentlyPlayedList,
  recordPlay,
  songPlayedBefore,
  updatePlay,
} from "./playHistory.ts";
import { removedPlayIds, removedPlaysAmong, removePlays, restorePlays } from "./playRemovals.ts";
import { createPlaylist, selectPlaylistPlays, selectPlaylistsLastPlayed } from "./playlists.ts";
import {
  listeningSums,
  rebuildSongTotals,
  selectCountedPlays,
  songCountedPlays,
  songTotalsDrift,
} from "./playTotals.ts";
import { contextSongs, recentlyPlayedEntries } from "./recentlyPlayed.ts";
import { selectDuplicateCheckFiles } from "./replacementDuplicates.ts";
import * as schema from "./schema.ts";
import { songArtwork } from "./songArtwork.ts";
import {
  artistFirstPlays,
  artistPlays,
  countedListening,
  countedListeningPage,
  creditedPlayTotals,
  songListening,
  songPlayTotals,
  summedCreditedPlayTotals,
  summedSongPlayTotals,
  trackPlayTotals,
} from "./stats.ts";
import { pendingStreamedGenres } from "./streamedGenres.ts";
import { applyPulledPage, selectUnpushed } from "./syncRows.ts";
import { tasteHistory } from "./taste.ts";
import { tastePlaysPage } from "./tastePages.ts";
import {
  addTrack,
  closeTestDatabase,
  migrateTestDatabase,
  openTestDatabase,
  snapshotTestDatabase,
  star,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";
import { selectDuplicateCopyDetails } from "./tracks.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 5, 17, 12);
const TODAY = Date.UTC(2026, 5, 17);
const RULES = "rules";
const FIRST: readonly [number, number] = [-Number.MAX_VALUE, 0];

const stream = (videoId: string, artist: string, albumId: string): YtAlbumSong => ({
  videoId,
  title: `Stream ${videoId}`,
  artists: [artist],
  album: `Album ${albumId}`,
  albumId,
  durationMs: 180_000,
  artworkUrl: `https://cover.test/${videoId}`,
  explicit: false,
});

const play = (
  trackId: number | string,
  startedAt: number,
  context: PlayContext | null = null,
  counted = true,
): PlayEvent => ({
  trackId: String(trackId),
  context,
  startedAt,
  listenedMs: counted ? 100_000 : 4_000,
  durationMs: 180_000,
  endReason: counted ? "completed" : "skipped",
  counted,
  source: "phone",
});

const settle = (db: TestDatabase): void => {
  for (let step = 0; step < 1_000; step++) if (settleKeptTotals(db, { songs: 50 })) return;
  throw new Error("kept totals never settled");
};

/** Records [event] as a whole play: started, then ended. */
const listen = (db: TestDatabase, event: PlayEvent, song?: YtAlbumSong): number => {
  const id = recordPlay(db, event, false, song);
  endPlay(db, id, event);
  return id;
};

const VIDEO = "aaaaaaaaaaa";
const OTHER_VIDEO = "bbbbbbbbbbb";

/**
 * A small library and its history. The plays to remove: the latest of a song played before, from
 * a playlist (`again`); the only play of a Library song (`only`); and the only play of a stream
 * (`streamed`), which is the latest of all.
 */
const listened = async () => {
  const db = await openTestDatabase();
  const kept = addTrack(db, { title: "Kept", artist: "Kept Artist", genre: "Rock" });
  const once = addTrack(db, { title: "Once", artist: "Once Artist", genre: "Jazz" });
  star(db, kept, NOW - 300 * DAY);
  star(db, once, NOW - 300 * DAY);
  const playlist = createPlaylist(
    db,
    "Mine",
    [{ source: "library", trackId: kept }],
    NOW - 200 * DAY,
  ).playlistId;
  const from: PlayContext = { kind: "playlist", id: String(playlist) };
  const other = stream(OTHER_VIDEO, "Other Artist", "MPREb_other");
  const target = stream(VIDEO, "Stream Artist", "MPREb_target");
  listen(db, play(kept, NOW - 100 * DAY));
  listen(db, play(kept, NOW - 90 * DAY, from));
  listen(db, play(kept, NOW - 60 * DAY, null, false));
  listen(db, play(`yt:${OTHER_VIDEO}`, NOW - 50 * DAY), other);
  const only = listen(db, play(once, NOW - 40 * DAY, from));
  const again = listen(db, play(kept, NOW - 3 * HOUR, from));
  const streamed = listen(db, play(`yt:${VIDEO}`, NOW - HOUR), target);
  settle(db);
  return {
    db,
    kept,
    once,
    playlist,
    from,
    only,
    again,
    streamed,
    removed: [only, again, streamed],
  };
};
type Listened = Awaited<ReturnType<typeof listened>>;

const WINDOWS: readonly StatsWindow[] = [
  statsWindow("week", NOW),
  statsWindow("year", NOW),
  statsWindow("all", NOW),
  { from: NOW - 41 * DAY, to: NOW - 2 * HOUR },
  { from: null, to: NOW - 2 * HOUR },
];
const everyWindow = <A>(read: (window: StatsWindow) => A): A[] => WINDOWS.map(read);

const release = (db: TestDatabase, trackId: number): FollowRelease => ({
  key: "deezer:1",
  artistKey: "once artist",
  title: "Out now",
  type: "album",
  releaseDate: "2026-06-01",
  artworkUrl: null,
  explicit: false,
  browseId: null,
  videoIds: [VIDEO],
  recordingKeys: [
    db
      .select({ key: schema.tracks.recordingKey })
      .from(schema.tracks)
      .where(eq(schema.tracks.id, trackId))
      .get()!.key!,
  ],
});

/** Every total and list that reads plays, by what it feeds. */
const READERS: Readonly<Record<string, (db: TestDatabase, at: Listened) => unknown>> = {
  "Listening History": (db) => listeningHistory(db),
  "Listening History's search": (db) => listeningHistory(db, undefined, "once"),
  "Listening History around a play": (db, at) => listeningHistoryAround(db, at.again - 2),
  "Listening History's newer plays": (db) => newerListeningHistory(db, { startedAt: 0, id: 0 }),
  "Home's Recently played and Most played": (db) => homePlays(db),
  "Android Auto's Home": (db) => homePlays(db, "files"),
  "Recently played's entries": (db) => recentlyPlayedEntries(db),
  "Recently played albums": (db) => recentlyPlayedAlbumShelf(db),
  "Recently played's See all": (db) => recentlyPlayedList(db),
  "a played playlist's songs": (db, at) => contextSongs(db, at.from),
  "play counts of queued songs": (db, at) =>
    songCountedPlays(db, [String(at.kept), String(at.once), `yt:${VIDEO}`]),
  "play counts of files": (db, at) => selectCountedPlays(db, [at.kept, at.once]),
  "listening sums": (db) => listeningSums(db),
  "a song played before": (db, at) =>
    [at.once, `yt:${VIDEO}`].map((id) => songPlayedBefore(db, play(id, NOW))),
  "recordings played": (db) => playedRecordingKeys(db).toSorted(),
  "Stats' songs": (db) => everyWindow((window) => songPlayTotals(db, window)),
  "Stats' songs, summed": (db) => everyWindow((window) => summedSongPlayTotals(db, window)),
  "Stats' songs, kept": (db) => everyWindow((window) => keptSongPlayTotals(db, window)),
  "Stats' files": (db) => everyWindow((window) => trackPlayTotals(db, window)),
  "Stats' chosen files": (db, at) =>
    everyWindow((window) => trackPlayTotals(db, window, [at.kept, at.once])),
  "Stats' credits": (db) => everyWindow((window) => creditedPlayTotals(db, window)),
  "Stats' credits, summed": (db) => everyWindow((window) => summedCreditedPlayTotals(db, window)),
  "Stats' credits, kept": (db) => everyWindow((window) => keptCreditedPlayTotals(db, window)),
  "Stats' artists": (db) => everyWindow((window) => playedArtistTotals(db, window)),
  "Stats' artists and albums": (db) => everyWindow((window) => playedEntityTotals(db, window)),
  "Stats' artists and albums, summed": (db) =>
    everyWindow((window) => summedPlayedTotals(db, window, true)),
  "Stats' artists and albums, kept": (db) =>
    everyWindow((window) => keptPlayedTotals(db, window, true)),
  "songs' listening": (db) => songListening(db),
  "streams' listening": (db) => everyWindow((window) => streamedListeningTotals(db, window)),
  "artists' first plays": (db) =>
    artistFirstPlays(
      db,
      db
        .select({ id: schema.artists.id })
        .from(schema.artists)
        .all()
        .map(({ id }) => id),
    ),
  "played artists' first plays": (db) =>
    playedArtistFirstPlays(
      db,
      playedArtistTotals(db, { from: null, to: NOW + DAY }).map(({ id }) => id),
    ),
  "an artist page's listening": (db, at) => artistPlays(db, artistOf(db, at.once), NOW),
  "an artist's played songs": (db, at) => playedArtistSongs(db, artistOf(db, at.once), NOW),
  "Discovery's plays": (db) => everyWindow((window) => discoveryPlays(db, window)),
  "Recap's plays": (db) => everyWindow((window) => recapPlays(db, window)),
  "when the owner listened": (db) => countedListening(db),
  "which Recaps there are": (db) => countedListeningPage(db, 0).rows,
  "playlists' Last played": (db) => selectPlaylistsLastPlayed(db),
  "playlists' plays": (db) => selectPlaylistPlays(db, NOW),
  "playlists' plays, kept": (db) => everyWindow((window) => keptPlaylistPlays(db, window)),
  "favorites' plays": (db) => selectFavoritePlays(db),
  "favorites' Last played": (db) => selectLatestCountedPlays(db),
  "favorites' streamed plays": (db) => withStreamedPlays(db, selectFavoritePlays(db)),
  "Made for You's songs": (db) => madeForYouListening(db, TODAY, NOW - 30 * DAY),
  "Made for You's oldest play": (db, at) => {
    // The oldest play is one that stays: ask of the plays from the first removed on.
    db.run(sql`SAVEPOINT oldest`);
    db.run(sql`UPDATE play_events SET counted = 0 WHERE id < ${at.only}`);
    const oldest = oldestCountedPlayAt(db);
    db.run(sql`ROLLBACK TO oldest`);
    db.run(sql`RELEASE oldest`);
    return oldest;
  },
  Throwbacks: (db) => throwbackPlays(db, [{ start: NOW - 41 * DAY, end: NOW }]),
  "the mixes' history": (db) => mixHistoryPage(db, 0),
  "the mixes' play totals": (db) => mixPlayTotals(db, NOW),
  "the mixes' play totals of files": (db, at) => mixPlayTotalsOf(db, NOW, [at.kept, at.once]),
  "the mixes' recordings played": (db) => mixPlayedRecordingKeys(db).toSorted(),
  "the mixes' recordings played of files": (db, at) =>
    mixPlayedRecordingKeysOf(db, [at.kept, at.once]).toSorted(),
  "the mixes' streams": (db) => mixStreamedPlays(db),
  "songs the owner knows": (db) => selectKnownVideos(db).toSorted(),
  "which videos the owner knows": (db) => selectKnownAmong(db, [VIDEO, OTHER_VIDEO]).toSorted(),
  "recordings counted": (db, at) => countedRecordings(db, release(db, at.once).recordingKeys),
  "a followed artist's new releases": (db, at) =>
    followReleaseListening(db, [release(db, at.once)]),
  "the taste profile": (db) => tasteHistory(db),
  "the taste profile's pages": (db) => tastePlaysPage(db, FIRST).rows,
  "the artist graph": (db) => graphPlays(db),
  "the artist graph's pages": (db) => graphPlayPage(db, FIRST).rows,
  "the artist graph's new plays": (db) => graphPlaysAfter(db, FIRST),
  "streams to classify": (db) => pendingGenreStreams(db, RULES),
  "the latest stream to classify": (db) => latestPendingGenreStream(db, RULES),
  "streams without a genre": (db) => pendingStreamedGenres(db, ""),
  "copies to merge": (db, at) => selectDuplicateCopyDetails(db, [at.kept, at.once]),
  "duplicates to check": (db) => selectDuplicateCheckFiles(db),
  "a shown song's cover": (db) =>
    songArtwork(db, {
      title: `Stream ${VIDEO}`,
      artist: "Stream Artist",
      album: null,
      videoId: VIDEO,
      artworkUrl: null,
      isAlbum: false,
    } as never),
};

const artistOf = (db: TestDatabase, trackId: number): number =>
  db
    .select({ id: schema.tracks.artistId })
    .from(schema.tracks)
    .where(eq(schema.tracks.id, trackId))
    .get()!.id;

describe("a removed play counts nowhere", async () => {
  const at = await listened();
  const open = snapshotTestDatabase(at.db);
  const removed = await open();
  removePlays(removed, at.removed, NOW);
  const undone = await open();
  restorePlays(undone, removePlays(undone, at.removed, NOW), NOW + 1);
  // What every reader is held to: the same history had the plays never been.
  const without = await open();
  without.delete(schema.playEvents).where(inArray(schema.playEvents.id, at.removed)).run();
  settle(without);

  for (const [name, read] of Object.entries(READERS))
    test(name, () => {
      const before = read(at.db, at);
      const after = read(removed, at);
      assert.notDeepEqual(after, before, "the removed plays are part of what this reads");
      assert.deepEqual(after, read(without, at));
      assert.deepEqual(read(undone, at), before);
    });

  test("the kept totals agree with the history, with no step left owed", () => {
    for (const db of [removed, undone]) {
      assert.equal(keptTotalsSettled(db), true);
      assert.deepEqual(songTotalsDrift(db), []);
      const kept = db.all(sql`SELECT * FROM song_totals ORDER BY song_id`);
      rebuildSongTotals(db);
      assert.deepEqual(db.all(sql`SELECT * FROM song_totals ORDER BY song_id`), kept);
    }
  });

  test("the plays' rows, the files, the stars and the playlists stay", () => {
    const rows = (db: TestDatabase) => ({
      plays: db.all(sql`SELECT id, song_id, track_id, video_id, sync_id, started_at, listened_ms,
        counted, end_reason, snapshot, streamed_song, context_id FROM play_events ORDER BY id`),
      tracks: db.all(sql`SELECT * FROM tracks ORDER BY id`),
      stars: db.all(sql`SELECT song_id, added_at, deleted FROM song_stars ORDER BY song_id`),
      items: db.all(sql`SELECT id, song_id, track_id, deleted, order_key FROM playlist_items
        ORDER BY id`),
    });
    assert.deepEqual(rows(removed), rows(at.db));
    assert.deepEqual(rows(undone), rows(at.db));
  });
});

const removals = (db: TestDatabase) =>
  db
    .select({
      playId: schema.playRemovals.playId,
      changedAt: schema.playRemovals.changedAt,
      deleted: schema.playRemovals.deleted,
      pushed: schema.playRemovals.pushed,
    })
    .from(schema.playRemovals)
    .all();

const shown = (db: TestDatabase): number[] => listeningHistory(db).rows.map(({ id }) => id);

const PULLED = "pulled|someone|180";

const pulled = (id: string, startedAt: number): SyncPlayRow => ({
  id,
  songId: PULLED,
  startedAt,
  listenedMs: 100_000,
  durationMs: 180_000,
  endReason: "completed",
  counted: true,
  contextType: null,
  contextId: null,
  source: "phone",
  importedFrom: null,
});

const pull = (db: TestDatabase, plays: readonly SyncPlayRow[]) =>
  applyPulledPage(
    db,
    { ...EMPTY_SYNC_TABLES, plays, cursor: "c", more: false },
    new Map([[PULLED, 1]]),
    NOW,
  );

/** A removal as another phone's would be stored, ahead of its play. */
const removalOf = (db: TestDatabase, playId: string, deleted = false) =>
  db.insert(schema.playRemovals).values({ playId, changedAt: NOW, deleted }).run();

describe("removals", () => {
  test("a removal is a row of its own that Undo turns into a newer tombstone", async () => {
    const { db, again } = await listened();
    const { syncId } = db
      .select({ syncId: schema.playEvents.syncId })
      .from(schema.playEvents)
      .where(eq(schema.playEvents.id, again))
      .get()!;
    assert.deepEqual(removePlays(db, [again, again], NOW), [again]);
    assert.deepEqual(removals(db), [
      { playId: syncId, changedAt: NOW, deleted: false, pushed: false },
    ]);
    assert.deepEqual(removePlays(db, [again], NOW + 5), [], "it's removed already");
    db.update(schema.playRemovals).set({ pushed: true }).run();
    // A clock set back still makes the later change the newer one.
    restorePlays(db, [again], NOW - DAY);
    const [undone] = removals(db);
    assert.ok(undone!.changedAt > NOW);
    assert.equal(undone!.deleted, true);
    assert.equal(undone!.pushed, false);
    assert.deepEqual(removePlays(db, [again], NOW - DAY), [again]);
    assert.ok(removals(db)[0]!.changedAt > undone!.changedAt);
    assert.equal(removals(db).length, 1);
  });

  test("only a play the list shows can be removed", async () => {
    const { db, kept, again } = await listened();
    const skipped = listen(db, play(kept, NOW, null, false));
    const imported = listen(db, play(kept, NOW + 1));
    db.update(schema.playEvents)
      .set({ importedFrom: "blackplayer" })
      .where(eq(schema.playEvents.id, imported))
      .run();
    assert.deepEqual(removePlays(db, [skipped, imported, 99_999, again], NOW), [again]);
    assert.equal(removals(db).length, 1);
  });

  test("a play from before plays had ids gets one to be removed by", async () => {
    const { db, again } = await listened();
    db.update(schema.playEvents).set({ syncId: null }).where(eq(schema.playEvents.id, again)).run();
    assert.deepEqual(removePlays(db, [again], NOW), [again]);
    assert.ok(!shown(db).includes(again));
    restorePlays(db, [again], NOW);
    assert.ok(shown(db).includes(again));
  });

  test("a play going on keeps its removal through its later progress and its end", async () => {
    const { db, kept } = await listened();
    const before = selectCountedPlays(db, [kept]).get(kept)!;
    const listenedBefore = listeningSums(db).listenedMs;
    const id = recordPlay(db, play(kept, NOW, null, false));
    assert.deepEqual(removePlays(db, [id], NOW), [], "it doesn't count yet");
    updatePlay(db, id, play(kept, NOW));
    assert.equal(selectCountedPlays(db, [kept]).get(kept), before + 1);
    assert.deepEqual(removePlays(db, [id], NOW), [id]);
    updatePlay(db, id, { ...play(kept, NOW), listenedMs: 150_000 });
    assert.equal(selectCountedPlays(db, [kept]).get(kept), before);
    assert.equal(endPlay(db, id, { ...play(kept, NOW), listenedMs: 170_000 }), true);
    assert.equal(selectCountedPlays(db, [kept]).get(kept), before);
    assert.ok(!shown(db).includes(id));
    assert.deepEqual(songTotalsDrift(db), []);
    assert.equal(keptTotalsSettled(db), true);
    // Undo brings it back as it ended.
    restorePlays(db, [id], NOW);
    assert.equal(listeningHistory(db).rows[0]?.id, id);
    assert.equal(selectCountedPlays(db, [kept]).get(kept), before + 1);
    assert.equal(listeningSums(db).listenedMs, listenedBefore + 170_000);
    assert.deepEqual(songTotalsDrift(db), []);
  });

  test("a play that ends unremoved says so", async () => {
    const { db, kept } = await listened();
    const id = recordPlay(db, play(kept, NOW));
    assert.equal(endPlay(db, id, play(kept, NOW)), false);
  });

  test("a removal whose play isn't here yet applies when the play arrives", async () => {
    const { db } = await listened();
    const before = listeningSums(db);
    removalOf(db, "early");
    removalOf(db, "undone", true);
    assert.deepEqual(listeningSums(db), before);
    pull(db, [pulled("early", NOW - 2 * DAY)]);
    settle(db);
    assert.equal(removals(db).length, 2);
    assert.deepEqual(listeningSums(db), before);
    assert.deepEqual(songTotalsDrift(db), []);
    pull(db, [pulled("undone", NOW - 3 * DAY)]);
    assert.notDeepEqual(listeningSums(db), before, "one brought back before it came counts");
    // The removal's later Undo brings its play back too.
    const [early] = db
      .select({ id: schema.playEvents.id })
      .from(schema.playEvents)
      .where(eq(schema.playEvents.syncId, "early"))
      .all();
    assert.ok(!shown(db).includes(early!.id));
    restorePlays(db, [early!.id], NOW);
    assert.ok(shown(db).includes(early!.id));
    assert.deepEqual(songTotalsDrift(db), []);
  });

  test("a removed play still goes to the Wave account", async () => {
    const { db, again } = await listened();
    const plays = () => selectUnpushed(db, 100, () => null).rows.plays.length;
    const before = plays();
    assert.ok(before > 0);
    removePlays(db, [again], NOW);
    assert.equal(plays(), before);
  });
});

/** Adds [plays] counted plays of [songs] songs, a play every ten minutes back from NOW. */
const addPlays = (db: TestDatabase, plays: number, songs: number): void => {
  const ids = Array.from({ length: songs }, (_, i) =>
    addTrack(db, { title: `Song ${i}`, artist: `Artist ${i % 20}`, album: `Album ${i % 40}` }),
  );
  db.run(sql`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x + 1 FROM n WHERE x < ${plays})
    INSERT INTO play_events (track_id, started_at, listened_ms, counted, end_reason, sync_id)
    SELECT ${ids[0]!} + x % ${songs}, ${NOW} - x * 600000, 100000, 1, 'completed', 'p' || x FROM n`);
};

/** Songs' totals, which come in no order, in one. */
const bySong = (totals: ReturnType<typeof summedSongPlayTotals> | null) =>
  totals?.toSorted((a, b) => a.sortKey.localeCompare(b.sortKey));

/** The history's rows read with no index to narrow them. */
const wholeHistoryReads = (queries: ReturnType<typeof traceQueries>["queries"]): string[] =>
  queries.flatMap(({ plan }) => plan.filter((step) => /^SCAN (play_events|gone|e|p)\b/.test(step)));

describe("a long history", () => {
  test("removing and Undo read the plays' own days, not the history", async () => {
    const db = await openTestDatabase({ through: "0097_deleted_genre_copies" });
    addPlays(db, 5_000, 60);
    await migrateTestDatabase(db);
    settle(db);
    const ids = [10, 2_000, 4_000];
    const removing = traceQueries(db, () => removePlays(db, ids, NOW));
    assert.deepEqual(removing.result, ids);
    const undoing = traceQueries(db, () => restorePlays(db, ids, NOW));
    for (const { queries } of [removing, undoing]) {
      assert.deepEqual(wholeHistoryReads(queries), []);
      const most = Math.max(...queries.map(({ rows }) => rows));
      assert.ok(most <= 200, `${most} rows from one statement`);
    }
    assert.equal(keptTotalsSettled(db), true);
    assert.deepEqual(songTotalsDrift(db), []);
    closeTestDatabase(db);
  });

  test("removing many plays at once leaves the totals right", async () => {
    const db = await openTestDatabase({ through: "0097_deleted_genre_copies" });
    addPlays(db, 5_000, 60);
    await migrateTestDatabase(db);
    settle(db);
    const before = bySong(songPlayTotals(db, statsWindow("year", NOW)));
    const ids = Array.from({ length: 700 }, (_, i) => 1 + i * 7);
    assert.equal(removePlays(db, ids, NOW).length, 700);
    settle(db);
    const window = statsWindow("year", NOW);
    assert.deepEqual(
      bySong(keptSongPlayTotals(db, window)),
      bySong(summedSongPlayTotals(db, window)),
    );
    assert.deepEqual(songTotalsDrift(db), []);
    restorePlays(db, ids, NOW);
    settle(db);
    assert.deepEqual(bySong(songPlayTotals(db, window)), before);
    closeTestDatabase(db);
  });

  test("a play removed while an upgrade's totals are still being summed leaves them right", async () => {
    const db = await openTestDatabase({ through: "0097_deleted_genre_copies" });
    addPlays(db, 5_000, 60);
    await migrateTestDatabase(db);
    settleKeptTotals(db, { songs: 1 });
    removePlays(db, [10, 4_990], NOW);
    settle(db);
    const window = statsWindow("all", NOW);
    assert.deepEqual(
      bySong(keptSongPlayTotals(db, window)),
      bySong(summedSongPlayTotals(db, window)),
    );
    assert.deepEqual(songTotalsDrift(db), []);
    closeTestDatabase(db);
  });

  test("a playlist's older play brought back by Undo before an upgrade's plays are summed keeps its date", async () => {
    const db = await openTestDatabase({ through: "0068_collaborative_playlists" });
    const from: PlayContext = { kind: "playlist", id: "7" };
    const track = addTrack(db, { title: "Kept", artist: "Kept Artist" });
    const older = recordPlay(db, play(track, TODAY + HOUR, from));
    await migrateTestDatabase(db);
    const newer = listen(db, play(track, TODAY + 2 * HOUR, from));
    // The day keeps no play for now, so no latest one either.
    removePlays(db, [older, newer], NOW);
    restorePlays(db, [older], NOW + 1);
    settle(db);
    assert.deepEqual(keptPlaylistPlays(db, statsWindow("all", NOW)), [
      { contextId: "7", recentPlays: 1, plays: 1, latestPlayAt: TODAY + HOUR },
    ]);
    closeTestDatabase(db);
  });

  test("which of some plays are removed now", async () => {
    const db = await openTestDatabase();
    const track = addTrack(db, { title: "Kept", artist: "Kept Artist" });
    const [first, second, third] = [1, 2, 3].map((at) => listen(db, play(track, TODAY + at)));
    removePlays(db, [first!, third!], NOW);
    assert.deepEqual(removedPlaysAmong(db, [first!, second!]), [first]);
    restorePlays(db, [first!], NOW + 1);
    assert.deepEqual(removedPlaysAmong(db, [first!, second!]), []);
    closeTestDatabase(db);
  });

  test("an upgrade from before held playlist deletes too ends as a new install does", async () => {
    const schemaOf = (db: TestDatabase) =>
      db.all(sql`SELECT type, name, sql AS body FROM sqlite_master ORDER BY type, name`);
    const db = await openTestDatabase({ through: "0095_recognized_songs" });
    addPlays(db, 20, 4);
    await migrateTestDatabase(db);
    const fresh = await openTestDatabase();
    assert.deepEqual(schemaOf(db), schemaOf(fresh));
    assert.deepEqual(db.all(sql`SELECT * FROM held_playlist_deletes`), []);
    settle(db);
    assert.deepEqual(removePlays(db, [3], NOW), [3]);
    assert.equal(listeningHistory(db).rows.length, 19);
    closeTestDatabase(db);
    closeTestDatabase(fresh);
  });

  test("the upgrade reads and rewrites no play", async () => {
    const steps = (await import("./playRemovalsMigration.ts")).mPlayRemovals
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim());
    // Triggers hold their work for a play's write; what runs at the upgrade is the rest.
    const ran = steps.filter((step) => !/^(CREATE|DROP) TRIGGER/.test(step));
    assert.deepEqual(
      ran.map((step) => step.replace(/\s+/g, " ").split(" ").slice(0, 3).join(" ")),
      [
        "CREATE TABLE `play_removals`",
        "CREATE INDEX `play_removals_pushed_idx`",
        "ALTER TABLE `play_events`",
        // The account is pulled from the start once, for the removals an older Wave read past.
        "UPDATE sync_state SET",
      ],
    );
  });

  test("a playlist's Last played still comes from its index alone", async () => {
    const { db, again } = await listened();
    removePlays(db, [again], NOW);
    const { queries } = traceQueries(db, () => selectPlaylistsLastPlayed(db));
    assert.ok(
      queries.some(({ plan }) =>
        plan.some((step) => /play_events .*USING COVERING INDEX/.test(step)),
      ),
      JSON.stringify(queries.map(({ plan }) => plan)),
    );
    assert.equal(db.all(removedPlayIds).length, 1);
  });
});
