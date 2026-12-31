/**
 * Playlist items point at songs (#2475): an item keeps its song and place through its song's
 * file leaving and coming back, a stream-only item has a song, two songs in one playlist merge
 * with their items in place, a search stores its video on the song, and the Wave account still
 * gets each entry by recording key and video id.
 */
import {
  EMPTY_SYNC_TABLES,
  finishSteps,
  joinArtists,
  readPlaylistEntrySong,
  readPullPage,
  type PlaylistSong,
  type UnsearchedSong,
  type YtAlbumSong,
} from "@wave/core";
import { asc, eq, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { test } from "node:test";

import { chunks } from "./chunks.ts";
import { creditSplits, relinkCredits } from "./credits.ts";
import { removeSongs } from "./missingSongs.ts";
import { linkPlaylistItemSongs, linkPlaylistItemSongsSteps } from "./playlistItemSongs.ts";
import {
  appendPlaylistSongs,
  createPlaylist,
  selectPlaylistEntries,
  settleUnsearchedEntries,
} from "./playlists.ts";
import * as schema from "./schema.ts";
import { rewriteEntries } from "./videoOriginals.ts";
import { fixPlaylistLinkRuns } from "./waitingItems.ts";
import { linkFileSongs, linkToSong, snapshotCandidate, streamCandidate } from "./songs.ts";
import { keyRecordings } from "./sync.ts";
import { applyPulledPage, selectUnpushed } from "./syncRows.ts";
import {
  addTrack,
  closeTestDatabase,
  migrateTestDatabase,
  openTestDatabase,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";

const NOW = 1_800_000_000_000;

const yt = (videoId: string, title: string, fields: Partial<YtAlbumSong> = {}): YtAlbumSong => ({
  videoId,
  title,
  artists: ["Paper Kites"],
  album: "Paper Moon",
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
  ...fields,
});

/** Adds a downloaded song (from [videoId], when given) and links it, as a download's save does. */
const addSong = (db: TestDatabase, title: string, videoId: string | null = null): number => {
  const id = addTrack(db, {
    title,
    artist: "Paper Kites",
    album: "Paper Moon",
    durationMs: 200_000,
  });
  if (videoId !== null)
    db.update(schema.tracks).set({ videoId }).where(eq(schema.tracks.id, id)).run();
  relinkCredits(db, creditSplits());
  keyRecordings(db);
  linkFileSongs(db, [id]);
  return id;
};

const library = (trackId: number): PlaylistSong => ({ source: "library", trackId });
const stream = (song: YtAlbumSong): PlaylistSong => ({ source: "stream", song });

/** A playlist's live items in order: what each plays and its song. */
const items = (db: TestDatabase, playlistId: number) =>
  db
    .select({
      syncId: schema.playlistItems.syncId,
      orderKey: schema.playlistItems.orderKey,
      trackId: schema.playlistItems.trackId,
      video: sql<string | null>`json_extract(${schema.playlistItems.ytSong}, '$.videoId')`,
      songId: schema.playlistItems.songId,
    })
    .from(schema.playlistItems)
    .where(
      sql`${schema.playlistItems.playlistId} = ${playlistId} AND ${schema.playlistItems.deleted} = 0`,
    )
    .orderBy(asc(schema.playlistItems.orderKey), asc(schema.playlistItems.syncId))
    .all();

const sources = (db: TestDatabase, playlistId: number) =>
  selectPlaylistEntries(db, playlistId).map((entry) =>
    entry.source === "library"
      ? `file:${entry.track.title}`
      : `${entry.source}:${entry.song.title}`,
  );

const songOfFile = (db: TestDatabase, trackId: number): number =>
  db.get<{ id: number }>(sql`SELECT song_id AS "id" FROM song_files WHERE track_id = ${trackId}`)!
    .id;

const aliasesOf = (db: TestDatabase, songId: number): string[] =>
  db
    .all<{ alias: string }>(
      sql`SELECT alias AS "alias" FROM song_aliases WHERE song_id = ${songId} ORDER BY alias`,
    )
    .map((row) => row.alias);

const deleteSong = (db: TestDatabase, trackId: number): void =>
  removeSongs(db, creditSplits(), [trackId], NOW);

test("an item survives deleting and downloading its song again, streaming it meanwhile", async () => {
  const db = await openTestDatabase();
  try {
    const first = addSong(db, "Low Tide", "vLow");
    const other = addSong(db, "Night Bus");
    const { playlistId } = createPlaylist(db, "Drive", [library(other), library(first)], NOW);
    const before = items(db, playlistId);
    const song = songOfFile(db, first);
    assert.equal(before[1]?.songId, song);

    deleteSong(db, first);
    const streaming = items(db, playlistId);
    assert.deepEqual(sources(db, playlistId), ["file:Night Bus", "stream:Low Tide"]);
    assert.deepEqual(
      streaming.map(({ syncId, orderKey, songId }) => ({ syncId, orderKey, songId })),
      before.map(({ syncId, orderKey, songId }) => ({ syncId, orderKey, songId })),
    );
    assert.equal(streaming[1]?.video, "vLow");

    const again = addSong(db, "Low Tide", "vLow");
    assert.equal(songOfFile(db, again), song);
    assert.deepEqual(sources(db, playlistId), ["file:Night Bus", "file:Low Tide"]);
    const back = items(db, playlistId);
    assert.equal(back[1]?.trackId, again);
    assert.deepEqual(
      back.map(({ syncId, orderKey, songId }) => ({ syncId, orderKey, songId })),
      before.map(({ syncId, orderKey, songId }) => ({ syncId, orderKey, songId })),
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("a song with no video comes back by its recording, and a song's other file takes its items", async () => {
  const db = await openTestDatabase();
  try {
    const first = addSong(db, "Low Tide");
    const { playlistId } = createPlaylist(db, "Drive", [library(first)], NOW);
    const song = songOfFile(db, first);
    deleteSong(db, first);
    // No video: it searches, keeping its song.
    assert.deepEqual(sources(db, playlistId), ["unsearched:Low Tide"]);
    assert.equal(items(db, playlistId)[0]?.songId, song);

    const again = addSong(db, "Low Tide");
    assert.deepEqual(items(db, playlistId)[0], {
      ...items(db, playlistId)[0],
      trackId: again,
      songId: song,
    });
    // A second copy of the song: deleting one leaves its items on the other.
    db.update(schema.tracks)
      .set({ path: "/Music/Paper Moon/Low Tide (copy).mp3" })
      .where(eq(schema.tracks.id, again))
      .run();
    const copy = addTrack(db, {
      title: "Low Tide",
      artist: "Paper Kites",
      album: "Paper Moon",
      durationMs: 200_000,
    });
    relinkCredits(db, creditSplits());
    keyRecordings(db);
    linkFileSongs(db, [copy]);
    assert.equal(songOfFile(db, copy), song);
    deleteSong(db, again);
    assert.equal(items(db, playlistId)[0]?.trackId, copy);
  } finally {
    closeTestDatabase(db);
  }
});

test("a stream-only item has its song, which a download of its video then plays", async () => {
  const db = await openTestDatabase();
  try {
    const { playlistId } = createPlaylist(db, "Drive", [], NOW);
    appendPlaylistSongs(db, playlistId, [stream(yt("vOnly", "Ocean Floor"))], NOW);
    // A video no song has yet waits for the pass a start or a pull runs.
    assert.equal(items(db, playlistId)[0]?.songId, null);
    linkPlaylistItemSongs(db);
    const song = items(db, playlistId)[0]?.songId;
    assert.ok(typeof song === "number");
    assert.ok(aliasesOf(db, song).includes("v:vOnly"));
    assert.deepEqual(sources(db, playlistId), ["stream:Ocean Floor"]);
    // Another playlist adding the same video finds the song by trigger.
    const night = createPlaylist(db, "Night", [stream(yt("vOnly", "Ocean Floor"))], NOW);
    assert.equal(items(db, night.playlistId)[0]?.songId, song);

    const file = addSong(db, "Ocean Floor", "vOnly");
    assert.equal(songOfFile(db, file), song);
    assert.deepEqual(sources(db, playlistId), ["file:Ocean Floor"]);
    assert.deepEqual(sources(db, night.playlistId), ["file:Ocean Floor"]);
  } finally {
    closeTestDatabase(db);
  }
});

test("two songs in one playlist merge into its first item, in its place, playing the file", async () => {
  const db = await openTestDatabase();
  try {
    const file = addSong(db, "Low Tide");
    const before = addSong(db, "Night Bus");
    const { playlistId } = createPlaylist(
      db,
      "Drive",
      [
        library(file),
        library(before),
        // Listed under another title and album, so nothing yet says it's the same recording.
        stream(yt("vSession", "Low Tide (Paper Session)", { album: "Sessions" })),
      ],
      NOW,
    );
    linkPlaylistItemSongs(db);
    const held = items(db, playlistId);
    const fileSong = songOfFile(db, file);
    const streamSong = held[2]?.songId;
    assert.ok(typeof streamSong === "number");
    assert.notEqual(streamSong, fileSong);

    // Added after the file's item (items added at once go by their sync id).
    db.run(
      sql`UPDATE playlist_items SET added_at = added_at + 1 WHERE sync_id = ${held[2]?.syncId}`,
    );
    // A scan reads the file's source video: it's the session's recording, so the songs merge.
    db.update(schema.tracks).set({ videoId: "vSession" }).where(eq(schema.tracks.id, file)).run();
    linkFileSongs(db, [file]);

    // A playlist keeps one entry per song: the one added later goes, as a pull would remove it.
    const merged = items(db, playlistId);
    assert.deepEqual(
      merged.map(({ syncId, orderKey }) => ({ syncId, orderKey })),
      held.slice(0, 2).map(({ syncId, orderKey }) => ({ syncId, orderKey })),
    );
    assert.deepEqual(
      merged.map((item) => item.songId),
      [fileSong, songOfFile(db, before)],
    );
    assert.deepEqual(sources(db, playlistId), ["file:Low Tide", "file:Night Bus"]);
    const gone = db.get<{ removedAt: number | null; pushed: number }>(
      sql`SELECT removed_at AS "removedAt", pushed AS "pushed" FROM playlist_items
        WHERE sync_id = ${held[2]?.syncId} AND deleted = 1`,
    );
    assert.deepEqual(gone, { removedAt: null, pushed: 0 });
    assert.equal(db.all(sql`SELECT 1 FROM songs WHERE id = ${streamSong}`).length, 0);
  } finally {
    closeTestDatabase(db);
  }
});

test("a search stores the video it found on the item's song", async () => {
  const db = await openTestDatabase();
  try {
    const listed: UnsearchedSong = {
      title: "Ocean Floor",
      artists: ["Paper Kites"],
      album: "Paper Moon",
      durationMs: 200_000,
      artworkUrl: null,
    };
    const { playlistId } = createPlaylist(
      db,
      "Imported",
      [{ source: "unsearched", song: listed }],
      NOW,
    );
    linkPlaylistItemSongs(db);
    const song = items(db, playlistId)[0]?.songId;
    assert.ok(typeof song === "number");
    assert.ok(!aliasesOf(db, song).some((alias) => alias.startsWith("v:")));

    settleUnsearchedEntries(db, listed, stream(yt("vFound", "Ocean Floor")), NOW + 1);
    const settled = items(db, playlistId)[0];
    assert.equal(settled?.video, "vFound");
    assert.ok(typeof settled?.songId === "number");
    assert.ok(aliasesOf(db, settled.songId).includes("v:vFound"));
  } finally {
    closeTestDatabase(db);
  }
});

test("shared playlists still sync by recording key and video id", async () => {
  const db = await openTestDatabase();
  const remote = await openTestDatabase();
  try {
    const first = addSong(db, "Low Tide", "vLow");
    const { playlistId } = createPlaylist(
      db,
      "Drive",
      [library(first), stream(yt("vOnly", "Ocean Floor"))],
      NOW,
    );
    const key = db
      .select({ key: schema.tracks.recordingKey })
      .from(schema.tracks)
      .where(eq(schema.tracks.id, first))
      .get()?.key;
    assert.ok(typeof key === "string");
    const pushed = () =>
      selectUnpushed(db, 100, () => null).rows.playlistEntries.map((entry) =>
        "songId" in entry
          ? {
              id: entry.id,
              orderKey: entry.orderKey,
              songId: entry.songId,
              video: entry.ytSong === null ? null : JSON.parse(entry.ytSong).videoId,
            }
          : entry,
      );
    const sent = pushed();
    assert.deepEqual(
      sent.map((entry) => ("songId" in entry ? [entry.songId, entry.video] : null)),
      [
        [key, null],
        [null, "vOnly"],
      ],
    );
    assert.ok(!JSON.stringify(selectUnpushed(db, 100, () => null).rows).includes("song_id"));

    // Deleted and downloaded again, the entry goes up as the same entry of the same recording.
    deleteSong(db, first);
    addSong(db, "Low Tide", "vLow");
    assert.deepEqual(pushed()[0], sent[0]);

    // Another phone with the song places the entries on its file and stream, each with its song.
    const theirs = addSong(remote, "Low Tide", "vLow");
    const page = readPullPage(
      JSON.stringify({
        ...EMPTY_SYNC_TABLES,
        ...selectUnpushed(db, 100, () => null).rows,
        cursor: "1",
        more: false,
      }),
    );
    assert.ok(page);
    applyPulledPage(remote, page, new Map([[key, theirs]]), NOW);
    finishSteps(linkPlaylistItemSongsSteps(remote));
    const remoteId = remote.select({ id: schema.playlists.id }).from(schema.playlists).get()?.id;
    assert.ok(remoteId !== undefined);
    const placed = items(remote, remoteId);
    assert.deepEqual(
      placed.map(({ trackId, video }) => [trackId, video]),
      [
        [theirs, null],
        [null, "vOnly"],
      ],
    );
    assert.equal(placed[0]?.songId, songOfFile(remote, theirs));
    assert.ok(typeof placed[1]?.songId === "number");
    assert.ok(aliasesOf(remote, placed[1].songId).includes("v:vOnly"));
    void playlistId;
  } finally {
    closeTestDatabase(db);
    closeTestDatabase(remote);
  }
});

test("the upgrade gives every existing item its song, once", async () => {
  const db = await openTestDatabase({ through: "0086_songs" });
  try {
    const file = addSong(db, "Low Tide", "vLow");
    const { playlistId } = createPlaylist(
      db,
      "Drive",
      [library(file), stream(yt("vOnly", "Ocean Floor")), stream(yt("vLow", "Low Tide"))],
      NOW,
    );
    await migrateTestDatabase(db);
    const linked = items(db, playlistId);
    const song = songOfFile(db, file);
    assert.deepEqual(
      linked.map((item) => item.songId === song),
      [true, false, true],
    );
    assert.ok(linked.every((item) => typeof item.songId === "number"));
    const songs = db.all(sql`SELECT id FROM songs`).length;
    linkPlaylistItemSongs(db);
    assert.equal(db.all(sql`SELECT id FROM songs`).length, songs);
  } finally {
    closeTestDatabase(db);
  }
});

/** Every third video a song already here shares its recording with, and some listed again or by name. */
const backlogSong = (at: number): PlaylistSong => {
  const title = `Song ${at}`;
  const artists = [`Artist ${at % 700}`, ...(at % 5 === 0 ? [`Guest ${at % 90}`] : [])];
  const song = { artists, album: `Album ${at % 900}`, durationMs: 180_000 + (at % 40) * 1000 };
  // An entry only listed, which some video before it already is.
  if (at % 11 === 0)
    return {
      source: "unsearched",
      song: {
        title: `Song ${at - 1}`,
        artworkUrl: null,
        ...song,
        artists: [`Artist ${(at - 1) % 700}`],
      },
    };
  // The same video under another credit, and another upload of the recording before it.
  if (at % 13 === 0) return stream(yt(`v${at - 2}`, `${title} (Live)`, song));
  // One song's video under another's credit: the two merge.
  if (at % 19 === 0) {
    const of = at - 4;
    return stream(
      yt(`v${at - 1}`, `Song ${of}`, {
        artists: [`Artist ${of % 700}`],
        album: `Album ${of % 900}`,
        durationMs: 180_000 + (of % 40) * 1000,
      }),
    );
  }
  if (at % 17 === 0) {
    const of = at - 3;
    return stream(
      yt(`v${at}`, `Song ${of}`, {
        artists: [`Artist ${of % 700}`, ...(of % 5 === 0 ? [`Guest ${of % 90}`] : [])],
        album: `Album ${of % 900}`,
        durationMs: 180_000 + (of % 40) * 1000,
      }),
    );
  }
  return stream(yt(`v${at}`, title, song));
};

/** Adds entries no song has yet to [playlistId], as a version from before this linking left them. */
const leaveWaiting = (
  db: TestDatabase,
  playlistId: number,
  entries: readonly PlaylistSong[],
  prefix = "b",
): void => {
  const rows = entries.map((entry, at) => {
    if (entry.source === "library") throw new Error("a backlog has no files");
    return [
      at,
      JSON.stringify(entry.source === "stream" ? entry.song : { ...entry.song, unsearched: true }),
    ];
  });
  db.run(sql`DROP TRIGGER IF EXISTS playlist_item_song_insert`);
  db.run(sql`INSERT INTO playlist_items (sync_id, playlist_id, yt_song, order_key, added_at, changed_at, phone_id)
    SELECT printf('%s%06d', ${prefix}, json_extract(value, '$[0]')), ${playlistId}, json_extract(value, '$[1]'),
      printf('a%06d', json_extract(value, '$[0]')), ${NOW}, ${NOW}, 'phone' FROM json_each(${JSON.stringify(rows)})`);
};

/** A Library of 40 files and a playlist of [size] entries no song has yet. */
const withBacklog = async (size: number): Promise<TestDatabase> => {
  const db = await openTestDatabase();
  for (let at = 0; at < 40; at++) addSong(db, `Song ${at}`, at % 2 === 0 ? `v${at}` : null);
  const { playlistId } = createPlaylist(db, "Backlog", [], NOW);
  leaveWaiting(
    db,
    playlistId,
    Array.from({ length: size }, (_, at) => backlogSong(at)),
  );
  return db;
};

/** What linking writes: the songs with their credits and aliases, and each entry's song. */
const linkedAs = (db: TestDatabase) => ({
  songs: db.all(sql`SELECT * FROM songs ORDER BY id`),
  aliases: db.all(sql`SELECT * FROM song_aliases ORDER BY alias, song_id`),
  artists: db.all(sql`SELECT * FROM song_artists ORDER BY song_id, position`),
  entries: db.all<{ deleted: number }>(
    sql`SELECT sync_id, song_id, track_id, deleted FROM playlist_items ORDER BY id`,
  ),
});

/**
 * Links a run of 100 entries a lookup, a song and an update at a time, each video or listed song
 * once a run: how the opening linked them all before it left them for later.
 */
const linkOneByOne = (db: TestDatabase): void => {
  const waiting = db.all<{ id: number; ytSong: string }>(
    sql`SELECT id AS "id", yt_song AS "ytSong" FROM playlist_items WHERE song_id IS NULL ORDER BY id`,
  );
  for (const run of chunks(waiting, 100)) {
    const groups = new Map<string, { link: ReturnType<typeof streamCandidate>; ids: number[] }>();
    for (const item of run) {
      const stored = readPlaylistEntrySong(item.ytSong);
      assert.ok(stored);
      const { title, artists, album, durationMs, artworkUrl } = stored.song;
      const [group, link] =
        stored.source === "stream"
          ? [stored.song.videoId, streamCandidate(stored.song, null)]
          : [
              JSON.stringify([title, artists, album, durationMs]),
              snapshotCandidate({
                recordingKey: null,
                title,
                artist: joinArtists(artists),
                album,
                durationMs,
                artworkUrl,
              }),
            ];
      const held = groups.get(group);
      if (held === undefined) groups.set(group, { link, ids: [item.id] });
      else held.ids.push(item.id);
    }
    for (const { link, ids } of groups.values()) {
      const { songId } = linkToSong(db, link.candidate, link.credit);
      for (const id of ids)
        db.run(sql`UPDATE playlist_items SET song_id = ${songId} WHERE id = ${id}`);
    }
  }
};

test("a backlog of 12,000 entries links as it did an entry at a time", async () => {
  const linked = async (link: (db: TestDatabase) => void) => {
    const db = await withBacklog(12_000);
    try {
      link(db);
      return linkedAs(db);
    } finally {
      closeTestDatabase(db);
    }
  };
  const inRuns = await linked((db) => finishSteps(linkPlaylistItemSongsSteps(db)));
  assert.ok(inRuns.songs.length > 8000);
  assert.ok(
    inRuns.entries.some((entry) => entry.deleted === 1),
    "some songs merged",
  );
  const oneByOne = await linked((db) =>
    db.transaction((tx) => linkOneByOne(tx as unknown as TestDatabase)),
  );
  sameRows(inRuns, oneByOne);
  // The upgrade's step too.
  sameRows(await linked((db) => db.transaction((tx) => linkPlaylistItemSongs(tx))), oneByOne);
});

/** The first row that differs: a diff of whole tables this long runs out of memory. */
const sameRows = (
  got: ReturnType<typeof linkedAs>,
  expected: ReturnType<typeof linkedAs>,
): void => {
  for (const table of ["songs", "aliases", "artists", "entries"] as const) {
    assert.equal(got[table].length, expected[table].length, table);
    got[table].forEach((row, at) => assert.deepEqual(row, expected[table][at], table));
  }
};

/**
 * The songs as a listener sees them, whatever their ids: each one's credit and aliases with the
 * entries it has, and what each entry plays.
 */
const songsSeen = (db: TestDatabase): string[] =>
  db
    .all<{ row: string }>(
      sql`SELECT json_array(s.title, s.artist, s.album, s.duration_ms, s.credit_source,
          (SELECT json_group_array(alias) FROM (SELECT alias FROM song_aliases
            WHERE song_id = s.id AND alias NOT LIKE 't:%' ORDER BY alias)),
          (SELECT json_group_array(name) FROM (SELECT name FROM song_artists
            WHERE song_id = s.id ORDER BY position)),
          (SELECT json_group_array(entry) FROM (
            SELECT json_array(sync_id, track_id, json_extract(yt_song, '$.videoId'), deleted) AS entry
            FROM playlist_items WHERE song_id = s.id ORDER BY sync_id)),
          (SELECT count(*) FROM play_events WHERE song_id = s.id)) AS "row"
        FROM songs AS s`,
    )
    .map(({ row }) => row)
    .toSorted();

/** Runs [between] with every entry linked at once at the opening, then with steps still to go. */
const bothWays = async (
  fill: (db: TestDatabase) => void,
  between: (db: TestDatabase) => void,
  stepsBefore = 0,
) => {
  const open = async (link: (db: TestDatabase) => () => void) => {
    const db = await openTestDatabase();
    try {
      fill(db);
      const finish = link(db);
      between(db);
      finish();
      assert.equal(db.all(sql`SELECT 1 FROM playlist_items WHERE song_id IS NULL`).length, 0);
      assert.equal(db.all(sql`SELECT 1 FROM playlist_link_runs`).length, 0);
      return songsSeen(db);
    } finally {
      closeTestDatabase(db);
    }
  };
  const atOnce = await open((db) => {
    db.transaction((tx) => linkOneByOne(tx as unknown as TestDatabase));
    return () => {};
  });
  const inSteps = await open((db) => {
    fixPlaylistLinkRuns(db);
    const steps = linkPlaylistItemSongsSteps(db);
    for (let step = 0; step < stepsBefore; step++) steps.next();
    return () => finishSteps(steps);
  });
  assert.deepEqual(inSteps, atOnce);
  return inSteps;
};

const playlistOf = (db: TestDatabase, name: string): number =>
  createPlaylist(db, name, [], NOW).playlistId;

/** Forty songs nothing else is. */
const others = (prefix: string, size = 40) =>
  Array.from({ length: size }, (_, at) =>
    stream(yt(`${prefix}${at}`, `${prefix} number ${at}`, { album: `${prefix} ${at}` })),
  );

test("a video listed again within 100 entries is linked once, by its first credit", async () => {
  const fill = (db: TestDatabase) => {
    leaveWaiting(db, playlistOf(db, "One"), [
      stream(yt("v1", "First name")),
      stream(yt("v9", "Second name")),
      ...others("o"),
    ]);
    leaveWaiting(db, playlistOf(db, "Two"), [stream(yt("v1", "Second name"))], "c");
  };
  const reference = await openTestDatabase();
  const whole = await openTestDatabase();
  const stepped = await openTestDatabase();
  try {
    for (const db of [reference, whole, stepped]) fill(db);
    linkOneByOne(reference);
    linkPlaylistItemSongs(whole);
    finishSteps(linkPlaylistItemSongsSteps(stepped));
    assert.deepEqual(linkedAs(whole), linkedAs(reference));
    assert.deepEqual(linkedAs(stepped), linkedAs(reference));
    assert.ok(linkedAs(stepped).entries.every((entry) => entry.deleted === 0));
  } finally {
    for (const db of [reference, whole, stepped]) closeTestDatabase(db);
  }
});

test("linking killed at any step and started again gives the same", async () => {
  const size = 420;
  const reference = await withBacklog(size);
  linkOneByOne(reference);
  const expected = linkedAs(reference);
  closeTestDatabase(reference);
  for (const killedEvery of [1, 2, 3, 7]) {
    const db = await withBacklog(size);
    try {
      let left = true;
      while (left) {
        fixPlaylistLinkRuns(db);
        const steps = linkPlaylistItemSongsSteps(db);
        for (let step = 0; left && step <= killedEvery; step++) left = steps.next().done !== true;
        steps.return();
      }
      sameRows(linkedAs(db), expected);
    } finally {
      closeTestDatabase(db);
    }
  }
});

test("a file that lands before its entry is linked plays there, and merges what it always did", async () => {
  const seen = await bothWays(
    (db) =>
      leaveWaiting(db, playlistOf(db, "Drive"), [
        ...others("o", 120),
        stream(yt("v1", "Low Tide (Audio)", { album: null })),
        stream(yt("v2", "Night Bus")),
        // The file is both: one stays.
        stream(yt("v3", "Slow Train")),
        stream(yt("v4", "Another name", { album: "Elsewhere" })),
      ]),
    (db) => {
      addSong(db, "Low Tide", "v1");
      addSong(db, "Night Bus");
      addSong(db, "Slow Train", "v4");
    },
    2,
  );
  const entries = seen.join("\n");
  assert.match(entries, /b000120\\",\d/);
  assert.match(entries, /b000121\\",\d/);
  assert.match(entries, /b00012[23]\\",[^\]]*,1\]/);
});

test("an entry rewritten before it is linked keeps who it was", async () => {
  const listedSong: UnsearchedSong = {
    title: "Low Tide",
    artists: ["Paper Kites"],
    album: "Paper Moon",
    durationMs: 200_000,
    artworkUrl: null,
  };
  const fill = (db: TestDatabase) =>
    leaveWaiting(db, playlistOf(db, "Drive"), [
      ...others("o", 120),
      { source: "unsearched", song: listedSong },
      stream(yt("v7", "Found elsewhere", { album: "Other" })),
    ]);
  const settled = await bothWays(fill, (db) => {
    settleUnsearchedEntries(db, listedSong, stream(yt("v7", "Found elsewhere")), NOW + 1);
  });
  assert.ok(settled.some((song) => song.includes("c:low tide") && song.includes("v:v7")));
  await bothWays(fill, (db) => {
    const entry = db.get<{ id: number; ytSong: string }>(
      sql`SELECT id AS "id", yt_song AS "ytSong" FROM playlist_items WHERE sync_id = 'b000005'`,
    )!;
    const original = yt("orig", "The original");
    rewriteEntries(
      db,
      [
        {
          itemId: entry.id,
          from: entry.ytSong,
          ytSong: JSON.stringify(original),
          takes: original,
        },
      ],
      NOW + 1,
    );
  });
});

test("a star, and an entry added, before a song's entries are linked change nothing", async () => {
  await bothWays(
    (db) =>
      leaveWaiting(db, playlistOf(db, "Drive"), [
        stream(yt("v1", "First name")),
        ...others("o", 130),
        stream(yt("v1", "Second name")),
        stream(yt("v2", "Second name")),
      ]),
    (db) => {
      const song = yt("v1", "Third name");
      const { candidate, credit } = streamCandidate(song, null);
      linkToSong(db, candidate, credit);
    },
    1,
  );
});

test("any one change half way through leaves songs, entries and stars as linking at once does", async () => {
  for (let seed = 0; seed < 16; seed++) {
    let state = seed * 7919 + 13;
    const pick = (below: number): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state % below;
    };
    // Few titles and videos, so most entries meet.
    const some = (): YtAlbumSong => {
      const title = pick(60);
      return yt(`v${pick(70)}`, `T${title}${pick(6) === 0 ? " (Live)" : ""}`, {
        artists: [`A${title % 5}`],
        album: `B${title % 7}`,
        durationMs: pick(8) === 0 ? 189_000 : 180_000,
      });
    };
    const size = 80 + pick(120);
    const entries = Array.from({ length: size }, (): PlaylistSong => {
      const song = some();
      const { title, artists, album, durationMs } = song;
      return pick(4) === 0
        ? { source: "unsearched", song: { title, artists, album, durationMs, artworkUrl: null } }
        : stream(song);
    });
    const [at, song] = [pick(size), some()];
    const entry = entries[at]!;
    await bothWays(
      (db) => {
        leaveWaiting(db, playlistOf(db, "One"), entries.slice(0, size >> 1));
        leaveWaiting(db, playlistOf(db, "Two"), entries.slice(size >> 1), "c");
      },
      (db) => {
        if (seed % 3 === 0) addSong(db, song.title, song.videoId);
        else if (entry.source === "unsearched")
          settleUnsearchedEntries(db, entry.song, stream(song), NOW + 1);
        else {
          const { candidate, credit } = streamCandidate(song, null);
          linkToSong(db, candidate, credit);
        }
      },
      1 + pick(12),
    );
  }
});

test("no step takes more than a few statements, joins and merges included", async () => {
  const db = await openTestDatabase();
  try {
    const heard = Array.from({ length: 100 }, (_, at) =>
      yt(`h${at}`, `Heard ${at}`, { album: `Album ${at}` }),
    );
    for (const song of heard) {
      const { candidate, credit } = streamCandidate(song, null);
      linkToSong(db, candidate, credit);
    }
    leaveWaiting(
      db,
      playlistOf(db, "Joins"),
      heard.map((song) => stream({ ...song, title: `${song.title} (Live)` })),
    );
    // Each is one song's video under another's credit: the two merge.
    leaveWaiting(
      db,
      playlistOf(db, "Merges"),
      Array.from({ length: 60 }, (_, at) =>
        stream(yt(`h${at}`, `Heard ${at + 30}`, { album: `Album ${at + 30}` })),
      ),
      "c",
    );
    let merges = 0;
    const steps = linkPlaylistItemSongsSteps(db, () => void (merges += 1));
    const costs: number[] = [];
    for (let done = false; !done;) {
      const { queries } = traceQueries(db, () => {
        done = steps.next().done === true;
      });
      costs.push(queries.length);
    }
    assert.ok(merges > 20, `${merges} merges`);
    assert.ok(Math.max(...costs) <= 40, `steps of ${costs.join(", ")} statements`);
    assert.ok(costs.toSorted((a, b) => a - b)[costs.length >> 1]! <= 30, costs.join(", "));
  } finally {
    closeTestDatabase(db);
  }
});

test("a backlog twice as long links in twice the statements, none reading a whole table", async () => {
  // Only new videos: each run of them takes the same few statements.
  const cost = async (size: number) => {
    const db = await openTestDatabase();
    try {
      const { playlistId } = createPlaylist(db, "Backlog", [], NOW);
      appendPlaylistSongs(
        db,
        playlistId,
        Array.from({ length: size }, (_, at) => stream(yt(`n${at}`, `New ${at}`))),
        NOW,
      );
      const { queries } = traceQueries(db, () => linkPlaylistItemSongs(db));
      assert.equal(items(db, playlistId).filter((item) => item.songId === null).length, 0);
      for (const { sql: text, plan } of queries)
        assert.doesNotMatch(
          plan.join("\n"),
          /SCAN (songs|song_aliases|song_artists|playlist_items)\b/,
          text,
        );
      return queries.length;
    } finally {
      closeTestDatabase(db);
    }
  };
  const [half, whole] = [await cost(400), await cost(800)];
  assert.ok(whole <= half * 2, `${half} statements for 400, ${whole} for 800`);
  assert.ok(whole < 800 / 2, `${whole} statements for 800 entries`);
});
