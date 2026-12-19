/**
 * Songs (#2470): every play points at a song, linked by Core's rules, through the track
 * lifecycle, pulls, imports and the upgrade that builds them. Ported from the reviewed patch
 * for songs downloaded again (#2466), as songs.
 */
import {
  albumKey,
  albumPlayTotals,
  artistPlayTotals,
  EMPTY_SYNC_TABLES,
  finishSteps,
  readPullPage,
  recordingKey,
  type PlayEvent,
  type StatsWindow,
  type SyncPlayRow,
  type YtAlbumSong,
} from "@wave/core";
import { eq, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { test } from "node:test";

import { saveImportedPlays } from "./blackPlayer.ts";
import { creditSplits, relinkCredits } from "./credits.ts";
import { keptTotalsSteps } from "./keptPlayTotals.ts";
import { homePlays, recordPlay } from "./playHistory.ts";
import { removeTracks } from "./save.ts";
import * as schema from "./schema.ts";
import { linkFileSongs, linkSongs, linkSongsSteps } from "./songs.ts";
import { creditedPlayTotals, songPlayTotals } from "./stats.ts";
import { importStream } from "./streamedCounter.ts";
import { applyPulledPage, selectUnpushed } from "./syncRows.ts";
import {
  addLibrary,
  addTrack,
  migrateTestDatabase,
  openTestDatabase,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";

const play = (trackId: number | string, startedAt: number): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: 180_000,
  durationMs: 180_000,
  endReason: "completed",
  counted: true,
  source: "phone",
});

const allTime = { from: null, to: 100_000 };

/** Adds a song, files it under its artists and links it, as a scan's save does. */
const addSong = (
  db: TestDatabase,
  title: string,
  album = "Paper Moon",
  edit?: (id: number) => void,
): number => {
  const id = addTrack(db, { title, artist: "Paper Kites", album });
  edit?.(id);
  relinkCredits(db, creditSplits());
  linkFileSongs(db, [id]);
  return id;
};

const pathOf = (db: TestDatabase, id: number) =>
  db.select().from(schema.tracks).where(eq(schema.tracks.id, id)).get()?.path ?? "";

/** Deletes the songs with their files, as the Library does, pruning what they leave empty. */
const deleteSongs = (db: TestDatabase, ...ids: number[]): void =>
  removeTracks(
    db,
    creditSplits(),
    ids.map((id) => pathOf(db, id)),
  );

/** The song of the Library file [trackId]. */
const songOf = (db: TestDatabase, trackId: number): number =>
  db.get<{ id: number }>(sql`SELECT song_id AS "id" FROM song_files WHERE track_id = ${trackId}`)
    .id;

/** Each song's counted plays, by song id. */
const playsBySong = (db: TestDatabase) =>
  Object.fromEntries(
    db
      .all<{ song: number | null; plays: number }>(
        sql`SELECT song_id AS "song", count(*) AS "plays" FROM play_events GROUP BY song_id`,
      )
      .map((row) => [String(row.song), row.plays]),
  );

/** Each album's and artist's counted plays, settled as the startup job settles them. */
const credited = (db: TestDatabase, window: StatsWindow = allTime) => {
  finishSteps(keptTotalsSteps(db));
  const credits = creditedPlayTotals(db, window);
  return {
    albums: albumPlayTotals(credits).map((album) => [album.sortKey, album.countedPlays]),
    artists: artistPlayTotals(credits).map((artist) => [artist.sortKey, artist.countedPlays]),
  };
};

test("a song deleted and downloaded again keeps its plays on one song", async () => {
  const db = await openTestDatabase();
  const song = addSong(db, "Low Tide");
  for (const at of [1_000, 2_000, 3_000]) recordPlay(db, play(song, at));
  const kept = addSong(db, "Night Bus");
  recordPlay(db, play(kept, 4_000));
  const before = credited(db);
  deleteSongs(db, song);
  const again = addSong(db, "Low Tide");
  recordPlay(db, play(again, 5_000));

  assert.equal(songOf(db, again), songOf(db, song));
  assert.deepEqual(playsBySong(db), { [songOf(db, again)]: 4, [songOf(db, kept)]: 1 });
  // The artist and album count the deleted file's plays as before.
  assert.deepEqual(credited(db), {
    albums: [["paper moon", 5]],
    artists: [["paper kites", 5]],
  });
  assert.deepEqual(before.artists, [["paper kites", 4]]);
});

test("a deleted song's plays wait for its recording, not a song with its title", async () => {
  const db = await openTestDatabase();
  const song = addSong(db, "Low Tide");
  recordPlay(db, play(song, 1_000));
  deleteSongs(db, song);
  // Another recording: the same title on another album.
  const live = addSong(db, "Low Tide", "Live at the Pier");
  assert.notEqual(songOf(db, live), songOf(db, song));
  const studio = addSong(db, "Low Tide");
  assert.equal(songOf(db, studio), songOf(db, song));
});

test("deleting every copy of a song at once keeps its plays for its artist and album", async () => {
  const db = await openTestDatabase();
  const played = addSong(db, "Low Tide");
  for (const at of [1_000, 2_000]) recordPlay(db, play(played, at));
  // The same recording again in another file, as a second download leaves it.
  const copy = addSong(db, "Low Tide", "paper moon");
  recordPlay(db, play(copy, 3_000));
  assert.equal(songOf(db, copy), songOf(db, played));
  // The artist and album stay in the Library with another song.
  addSong(db, "Night Bus");
  const before = credited(db);

  deleteSongs(db, played, copy);

  assert.deepEqual(credited(db), before);
  const again = addSong(db, "Low Tide");
  assert.deepEqual(playsBySong(db), { [songOf(db, again)]: 3 });
  assert.deepEqual(credited(db), before);
});

test("an artist and album that leave with a song and come back get its plays back", async () => {
  const db = await openTestDatabase();
  const song = addTrack(db, { title: "Low Tide", artist: "Paper Kites", album: "Paper Moon" });
  relinkCredits(db, creditSplits());
  for (const at of [1_000, 2_000, 3_000]) recordPlay(db, play(song, at));
  const before = credited(db);
  deleteSongs(db, song);
  assert.deepEqual(credited(db), { albums: [], artists: [] });
  // The song keeps its album, by key, for the album that comes back.
  assert.deepEqual(db.all(sql`SELECT album_key AS "key" FROM songs`), [
    { key: albumKey("Paper Moon", "Paper Kites") },
  ]);

  addSong(db, "Night Bus");

  assert.deepEqual(credited(db), {
    albums: [["paper moon", 3]],
    artists: [["paper kites", 3]],
  });
  assert.deepEqual(before.artists, [["paper kites", 3]]);
});

test("a deleted file loses only its own alias; the song keeps its key and video", async () => {
  const db = await openTestDatabase();
  const song = addSong(db, "Low Tide", "Paper Moon", (id) =>
    db.run(sql`UPDATE tracks SET video_id = 'vid-low' WHERE id = ${id}`),
  );
  recordPlay(db, play(song, 1_000));
  const aliases = () =>
    db
      .all<{ alias: string }>(sql`SELECT alias AS "alias" FROM song_aliases ORDER BY alias`)
      .map((row) => row.alias.split(":")[0]);
  assert.deepEqual(aliases(), ["c", "k", "r", "t", "v"]);
  deleteSongs(db, song);
  assert.deepEqual(aliases(), ["c", "k", "r", "v"]);
});

const stream = (videoId: string, title: string): YtAlbumSong => ({
  videoId,
  title,
  artists: ["Paper Kites"],
  album: "Paper Moon",
  artworkUrl: null,
  durationMs: 181_000,
  explicit: false,
  albumId: null,
});

test("a streamed song and its download are one song, their plays adding up", async () => {
  const db = await openTestDatabase();
  recordPlay(db, play("yt:vid-low", 1_000), false, stream("vid-low", "Low Tide"));
  recordPlay(db, play("yt:vid-low", 2_000), false, stream("vid-low", "Low Tide"));
  const download = addSong(db, "Low Tide", "Paper Moon", (id) =>
    db.run(sql`UPDATE tracks SET video_id = 'vid-low' WHERE id = ${id}`),
  );
  recordPlay(db, play(download, 3_000));

  assert.deepEqual(playsBySong(db), { [songOf(db, download)]: 3 });
  // The file's credit wins over the stream's.
  assert.deepEqual(db.all(sql`SELECT credit_source AS "source" FROM songs`), [{ source: "file" }]);
});

test("a retagged file keeps its song and merges the song its new key belongs to", async () => {
  const db = await openTestDatabase();
  const file = addSong(db, "Low Tide");
  recordPlay(db, play(file, 1_000));
  // A stream of the recording the file is retagged to.
  recordPlay(db, play("yt:vid-bus", 2_000), false, stream("vid-bus", "Night Bus"));
  const song = songOf(db, file);

  db.run(sql`UPDATE tracks SET title = 'Night Bus', title_sort = 'night bus',
    recording_key = ${recordingKey({
      title: "Night Bus",
      album: "Paper Moon",
      albumArtist: "Paper Kites",
      discNumber: null,
      trackNumber: null,
    })} WHERE id = ${file}`);
  linkFileSongs(db, [file]);

  assert.equal(songOf(db, file), song);
  assert.deepEqual(playsBySong(db), { [song]: 2 });
  assert.deepEqual(db.all(sql`SELECT title AS "title" FROM songs`), [{ title: "Night Bus" }]);
});

test("BlackPlayer's and the old counter's imported plays link to their songs", async () => {
  const db = await openTestDatabase();
  const file = addSong(db, "Low Tide");
  saveImportedPlays(db, [
    { trackId: file, startedAt: 1_000 },
    { trackId: file, startedAt: 2_000 },
  ]);
  importStream(db, stream("vid-bus", "Night Bus"), 3_000);
  importStream(db, stream("vid-bus", "Night Bus"), 4_000);

  const songs = db.all<{ song: number | null; plays: number }>(
    sql`SELECT song_id AS "song", count(*) AS "plays" FROM play_events GROUP BY song_id ORDER BY 2`,
  );
  assert.equal(songs.length, 2);
  assert.ok(songs.every((row) => row.song !== null && row.plays === 2));
  assert.ok(songs.some((row) => row.song === songOf(db, file)));
});

test("pulled plays link to songs once the pull settles, and none goes up again", async () => {
  const db = await openTestDatabase();
  const file = addSong(db, "Low Tide");
  const key = db.get<{ key: string }>(
    sql`SELECT recording_key AS "key" FROM tracks WHERE id = ${file}`,
  ).key;
  const pulled = (id: string, at: number, row: Partial<SyncPlayRow>): SyncPlayRow => ({
    id,
    songId: key,
    startedAt: at,
    listenedMs: 180_000,
    durationMs: 180_000,
    endReason: "completed",
    counted: true,
    contextType: null,
    contextId: null,
    source: "phone",
    importedFrom: null,
    ...row,
  });
  const snapshot = {
    title: "Night Bus",
    artist: "Paper Kites",
    album: "Paper Moon",
    artworkPath: null,
    thumbPath: null,
  };
  const page = readPullPage(
    JSON.stringify({
      ...EMPTY_SYNC_TABLES,
      plays: [
        pulled("p-file", 1_000, {}),
        pulled("p-stream", 2_000, { songId: "night bus key", videoId: "vid-bus", snapshot }),
        pulled("p-other", 3_000, { songId: "night bus key", snapshot }),
      ],
      cursor: "1",
      more: false,
    }),
  );
  assert.ok(page);
  applyPulledPage(db, page, new Map([[key, file]]), 10_000);
  finishSteps(linkSongsSteps(db));

  const plays = db.all<{ id: string; song: number | null; pushed: number }>(
    sql`SELECT sync_id AS "id", song_id AS "song", pushed AS "pushed" FROM play_events
      ORDER BY started_at`,
  );
  assert.deepEqual(
    plays.map((row) => [row.id, row.pushed]),
    [
      ["p-file", 1],
      ["p-stream", 1],
      ["p-other", 1],
    ],
  );
  assert.equal(plays[0]!.song, songOf(db, file));
  // The stream and the play of its recording are one song.
  assert.ok(plays[1]!.song !== null && plays[1]!.song === plays[2]!.song);
  assert.notEqual(plays[1]!.song, plays[0]!.song);
  assert.deepEqual(selectUnpushed(db, 100, () => null).rows.plays, []);
});

/**
 * A phone like the tester's on the Wave before songs: 700 songs, a few hundred deleted and
 * downloaded again (with the same recording key, or the same video), streamed songs since
 * downloaded, plays from before recording keys, and plays pulled for songs it has no file
 * for, 6,000 plays in all.
 */
const testerPhone = async () => {
  const db = await openTestDatabase({ through: "0085_left_credits" });
  addLibrary(db, { tracks: 700, artists: 28, albums: 70 });
  relinkCredits(db, creditSplits());
  const tracks = db.all<{
    id: number;
    key: string;
    title: string;
    artist: string;
    album: string;
    albumId: number;
  }>(
    sql`SELECT t.id AS "id", t.recording_key AS "key", t.title AS "title",
        t.artist_credit AS "artist", a.title AS "album", a.id AS "albumId"
      FROM tracks AS t JOIN albums AS a ON a.id = t.album_id ORDER BY t.id`,
  );
  // Every tenth song downloaded from a video.
  db.run(sql`UPDATE tracks SET video_id = 'vid-' || id WHERE id % 10 = 0`);
  const snapshot = (track: (typeof tracks)[number]) =>
    JSON.stringify({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artworkPath: null,
      thumbPath: null,
    });
  const plays: string[] = [];
  // Each song's counted plays, by its file now.
  const counted = new Map<number, number>();
  let current = 0;
  const add = (row: string) => {
    plays.push(row);
    counted.set(current, (counted.get(current) ?? 0) + 1);
  };
  let at = 1_000;
  tracks.forEach((track, index) => {
    current = track.id;
    // Three plays of the file itself.
    for (let n = 0; n < 3; n++)
      add(`(${track.id}, NULL, NULL, ${(at += 1_000)}, ${track.key ? `'${track.key}'` : "NULL"},
        NULL, ${`'${snapshot(track)}'`}, 'l-${track.id}-${n}')`);
    if (index % 7 < 3) {
      // Deleted and downloaded again with the same recording key: its old file's plays.
      const old = 1_000_000 + track.id;
      for (let n = 0; n < 2; n++)
        add(`(${old}, NULL, ${track.albumId}, ${(at += 1_000)}, '${track.key}', NULL,
          '${snapshot(track)}', 'd-${track.id}-${n}')`);
      plays.push(`DTA:${old}:${track.id}`);
    } else if (index % 7 === 3) {
      // Deleted before recording keys: its old file's plays kept only their snapshot.
      add(`(${2_000_000 + track.id}, NULL, NULL, ${(at += 1_000)}, NULL, NULL,
        '${snapshot(track)}', NULL)`);
    } else if (index % 7 === 4) {
      // Pulled from the account for a song with no file here then.
      add(`(NULL, NULL, NULL, ${(at += 1_000)}, '${track.key}', NULL, '${snapshot(track)}',
        'u-${track.id}')`);
    }
    if (track.id % 10 === 0)
      for (let n = 0; n < 2; n++)
        add(`(NULL, 'vid-${track.id}', NULL, ${(at += 1_000)}, 'streamed ${track.id}',
          '${JSON.stringify({
            videoId: `vid-${track.id}`,
            title: `${track.title} (Official Video)`,
            artists: [track.artist],
            album: null,
            artworkUrl: null,
            durationMs: 180_000,
            explicit: false,
            albumId: null,
          })}', '${snapshot(track)}', 's-${track.id}-${n}')`);
  });
  const rows = plays.filter((row) => !row.startsWith("DTA:"));
  // Fill up to 6,000 plays with more plays of the files.
  for (let n = 0; rows.length < 6_000; n++) {
    const track = tracks[n % tracks.length]!;
    counted.set(track.id, (counted.get(track.id) ?? 0) + 1);
    rows.push(`(${track.id}, NULL, NULL, ${(at += 1_000)}, '${track.key}', NULL,
      '${snapshot(track)}', 'x-${n}')`);
  }
  db.run(
    sql.raw(`INSERT INTO play_events (track_id, video_id, album_id, started_at, recording_key,
      streamed_song, snapshot, sync_id, listened_ms, duration_ms, end_reason, counted, source)
      SELECT column1, column2, column3, column4, column5, column6, column7, column8,
        180000, 180000, 'completed', 1, 'phone' FROM (VALUES ${rows.join(", ")})`),
  );
  for (const row of plays.filter((each) => each.startsWith("DTA:"))) {
    const [, old, track] = row.split(":");
    db.run(sql`INSERT INTO deleted_track_artists (track_id, artist_id, position)
      SELECT ${Number(old)}, artist_id, position FROM track_artists WHERE track_id = ${Number(track)}`);
  }
  return { db, tracks, counted };
};

/** What [counted] plays by file credit, as `credited` reads it: each file's album and artists. */
const creditedByFile = (db: TestDatabase, counted: ReadonlyMap<number, number>) => {
  const sum = (rows: readonly { track: number; key: string }[]) => {
    const totals = new Map<string, number>();
    for (const row of rows)
      totals.set(row.key, (totals.get(row.key) ?? 0) + (counted.get(row.track) ?? 0));
    return [...totals].filter(([, plays]) => plays > 0).toSorted(([a], [b]) => a.localeCompare(b));
  };
  return {
    albums: sum(
      db.all(sql`SELECT t.id AS "track", a.title_sort AS "key" FROM tracks AS t
        JOIN albums AS a ON a.id = t.album_id`),
    ),
    artists: sum(
      db.all(sql`SELECT ta.track_id AS "track", a.sort AS "key" FROM track_artists AS ta
        JOIN artists AS a ON a.id = ta.artist_id`),
    ),
  };
};

const sortedByKey = (credits: ReturnType<typeof credited>) => ({
  albums: credits.albums.toSorted(([a], [b]) => String(a).localeCompare(String(b))),
  artists: credits.artists.toSorted(([a], [b]) => String(a).localeCompare(String(b))),
});

/** Everything songs are: to see that linking again changes nothing. */
const songState = (db: TestDatabase) => ({
  songs: db.all(sql`SELECT * FROM songs ORDER BY id`),
  aliases: db.all(sql`SELECT * FROM song_aliases ORDER BY alias, song_id`),
  artists: db.all(sql`SELECT * FROM song_artists ORDER BY song_id, position`),
  files: db.all(sql`SELECT * FROM song_files ORDER BY track_id`),
  plays: db.all(sql`SELECT id, song_id FROM play_events ORDER BY id`),
});

test("the upgrade gives every play its song, the tester's deleted songs' to their downloads again", async () => {
  const { db, tracks, counted } = await testerPhone();
  assert.equal(db.get<{ n: number }>(sql`SELECT count(*) AS "n" FROM play_events`).n, 6_000);

  const started = performance.now();
  await migrateTestDatabase(db);
  const took = performance.now() - started;
  const once = songState(db);
  await migrateTestDatabase(db);
  linkSongs(db);

  assert.deepEqual(songState(db), once);
  assert.equal(
    db.get<{ n: number }>(sql`SELECT count(*) AS "n" FROM play_events WHERE song_id IS NULL`).n,
    0,
  );
  const songOfPlay = (syncId: string) =>
    db.get<{ id: number }>(sql`SELECT song_id AS "id" FROM play_events WHERE sync_id = ${syncId}`)
      .id;
  tracks.forEach((track, index) => {
    const song = songOf(db, track.id);
    if (index % 7 < 3) assert.equal(songOfPlay(`d-${track.id}-0`), song, `deleted ${track.id}`);
    if (index % 7 === 3) {
      const old = db.get<{ id: number }>(
        sql`SELECT song_id AS "id" FROM play_events WHERE track_id = ${2_000_000 + track.id}`,
      ).id;
      assert.equal(old, song, `before keys ${track.id}`);
    }
    if (index % 7 === 4) assert.equal(songOfPlay(`u-${track.id}`), song, `pulled ${track.id}`);
    if (track.id % 10 === 0) assert.equal(songOfPlay(`s-${track.id}-0`), song, `video ${track.id}`);
  });
  // Every play counts for its song's file's artists and album: its old files', its streams'.
  assert.deepEqual(
    sortedByKey(credited(db, { from: null, to: Number.MAX_SAFE_INTEGER })),
    creditedByFile(db, counted),
  );
  // oxlint-disable-next-line no-console -- the test's record of the time it saw
  console.log(`the upgrade linked 700 songs and 6,000 plays in ${Math.round(took)} ms`);
});

test("linking a history reads by index: no statement scans a table once per song", async () => {
  const { db } = await testerPhone();
  await migrateTestDatabase(db);
  db.run(sql`DELETE FROM songs`);
  db.run(sql`DELETE FROM song_aliases`);
  db.run(sql`DELETE FROM song_artists`);
  db.run(sql`DELETE FROM song_files`);
  db.run(sql`UPDATE play_events SET song_id = NULL`);

  const { queries } = traceQueries(db, () => linkSongs(db));

  const scans = new Map<string, number>();
  for (const query of queries)
    // A multi-row VALUES list is a scan of its constant rows, not of a table.
    if (query.plan.some((step) => /^SCAN (?!CONSTANT ROW|\d+-ROW VALUES CLAUSE)/.test(step)))
      scans.set(query.sql, (scans.get(query.sql) ?? 0) + 1);
  // The two reads of what has no song yet; nothing that runs per song or play scans.
  assert.deepEqual(
    [...scans].filter(([, times]) => times > 1),
    [],
  );
  assert.ok(scans.size <= 2, [...scans.keys()].join("\n"));
  // A bounded number of statements a song: one linking each, and a write per song's plays.
  const songs = db.get<{ n: number }>(sql`SELECT count(*) AS "n" FROM songs`).n;
  assert.ok(queries.length < songs * 12, `${queries.length} statements for ${songs} songs`);
});

test("the songs' triggers look rows up by index, never through every play", async () => {
  const db = await openTestDatabase();
  const triggers = db.all<{ name: string; body: string }>(
    sql`SELECT name, sql AS body FROM sqlite_master WHERE type = 'trigger'
      AND name IN ('song_file_gone', 'play_song_insert', 'play_song_track', 'song_file_plays_insert',
        'song_file_plays_update', 'song_totals_insert', 'song_totals_change', 'song_totals_delete')`,
  );
  assert.equal(triggers.length, 8);
  for (const { name, body } of triggers) {
    const when = /\bWHEN\b([\s\S]*?)\bBEGIN\b/.exec(body)?.[1];
    const statements = [
      ...(when === undefined ? [] : [`SELECT ${when}`]),
      ...(/\bBEGIN\b([\s\S]*)\bEND\b/.exec(body)?.[1] ?? "")
        .split(";")
        .map((statement) => statement.trim())
        .filter((statement) => statement !== ""),
    ];
    for (const statement of statements) {
      const plain = statement.replace(/\b(new|old)\.\w+/g, "1");
      const plan = db
        .all<{ detail: string }>(sql.raw(`EXPLAIN QUERY PLAN ${plain}`))
        .map((row) => row.detail)
        .join(" | ");
      assert.doesNotMatch(plan, /\bSCAN (?!CONSTANT ROW)/, `${name}: ${plan}`);
    }
  }
});

/**
 * The reported case end to end (#2466): a tester deleted about 650 songs and downloaded about
 * 260 of them again. After the upgrade, each re-downloaded song shows every earlier play in
 * Home's Most played, Stats and Recap (a period's song ranking), in every period.
 */
test("the tester's re-downloaded songs show their earlier plays in Most played, Stats and Recap", async () => {
  const db = await openTestDatabase({ through: "0085_left_credits" });
  addLibrary(db, { tracks: 310, artists: 20, albums: 40 });
  relinkCredits(db, creditSplits());
  const tracks = db.all<{
    id: number;
    key: string;
    title: string;
    artist: string;
    album: string;
    albumId: number;
  }>(
    sql`SELECT t.id AS "id", t.recording_key AS "key", t.title AS "title",
        t.artist_credit AS "artist", a.title AS "album", a.id AS "albumId"
      FROM tracks AS t JOIN albums AS a ON a.id = t.album_id
      WHERE t.recording_key LIKE 'library-recording-%' ORDER BY t.id`,
  );
  assert.equal(tracks.length, 310);
  const snapshot = (title: string, artist: string, album: string) =>
    `'${JSON.stringify({ title, artist, album, artworkPath: null, thumbPath: null })}'`;
  const rows: string[] = [];
  const earlier = { from: 0, to: 999_999_999 };
  const later = { from: 1_000_000_000, to: 1_999_999_999 };
  let early = 1_000;
  let late = later.from;
  const again = tracks.slice(0, 260);
  const kept = tracks.slice(260);
  for (const track of again) {
    const shown = snapshot(track.title, track.artist, track.album);
    // Ten plays of the deleted file, a year ago, then one of the download.
    for (let n = 0; n < 10; n++)
      rows.push(`(${1_000_000 + track.id}, ${track.albumId}, ${(early += 1_000)}, '${track.key}',
        ${shown})`);
    rows.push(`(${track.id}, NULL, ${(late += 1_000)}, '${track.key}', ${shown})`);
  }
  for (const track of kept)
    for (let n = 0; n < 3; n++)
      rows.push(`(${track.id}, NULL, ${(late += 1_000)}, '${track.key}',
        ${snapshot(track.title, track.artist, track.album)})`);
  // The other 390 deleted songs, never downloaded again.
  for (let n = 0; n < 390; n++)
    for (let p = 0; p < 2; p++)
      rows.push(`(${3_000_000 + n}, NULL, ${(early += 1_000)}, 'gone-recording-${n}',
        ${snapshot(`Gone ${n}`, "Gone Artist", "Gone Album")})`);
  db.run(
    sql.raw(`INSERT INTO play_events (track_id, album_id, started_at, recording_key, snapshot,
      listened_ms, duration_ms, end_reason, counted, source)
      SELECT column1, column2, column3, column4, column5, 180000, 180000, 'completed', 1, 'phone'
      FROM (VALUES ${rows.join(", ")})`),
  );

  await migrateTestDatabase(db);
  finishSteps(keptTotalsSteps(db));

  const byFile = (window: StatsWindow) =>
    new Map(
      songPlayTotals(db, window).flatMap(({ song, countedPlays }) =>
        song.kind === "library" && song.id > 0 ? [[song.id, countedPlays] as const] : [],
      ),
    );
  const forever = { from: null, to: Number.MAX_SAFE_INTEGER };
  const [all, before, after] = [byFile(forever), byFile(earlier), byFile(later)];
  for (const track of again) {
    assert.equal(all.get(track.id), 11, `all time ${track.id}`);
    assert.equal(before.get(track.id), 10, `a year ago ${track.id}`);
    assert.equal(after.get(track.id), 1, `this year ${track.id}`);
  }
  for (const track of kept) assert.equal(all.get(track.id), 3, `kept ${track.id}`);
  // Every song counts once: the files', and the gone songs' as the songs they keep.
  const ranking = songPlayTotals(db, forever);
  assert.equal(ranking.length, 700);
  assert.equal(
    ranking.reduce((sum, row) => sum + row.countedPlays, 0),
    260 * 11 + 50 * 3 + 390 * 2,
  );
  // Home's Most played: the re-downloaded songs, with every play.
  const { mostPlayed } = homePlays(db);
  assert.equal(mostPlayed.length, 10);
  for (const row of mostPlayed) {
    assert.equal(row.source, "library");
    assert.ok(row.source === "library" && again.some((track) => track.id === row.track.id));
    assert.equal(row.playCount, 11);
  }
});

test("the upgrade keeps apart deleted songs whose plays kept no credit", async () => {
  const db = await openTestDatabase({ through: "0085_left_credits" });
  // Files deleted before the listening history: its upgrade kept no title or artist for them.
  const unknown = JSON.stringify({ title: "Unknown song", artist: "", album: null });
  for (const track of [9_001, 9_002, 9_003])
    db.run(sql`INSERT INTO play_events (track_id, snapshot, started_at, listened_ms, duration_ms,
        end_reason, counted, source)
      VALUES (${track}, ${unknown}, ${track}, 180000, 180000, 'completed', 1, 'phone')`);

  await migrateTestDatabase(db);

  const songs = db.all<{ song: number }>(
    sql`SELECT DISTINCT song_id AS "song" FROM play_events WHERE song_id IS NOT NULL`,
  );
  assert.equal(songs.length, 3);
});
