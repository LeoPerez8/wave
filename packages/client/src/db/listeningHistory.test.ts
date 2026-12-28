import assert from "node:assert/strict";
import { test } from "node:test";
import { eq, sql } from "drizzle-orm";
import type { PlayEvent } from "@wave/core";

import {
  latestListeningHistory,
  listeningHistory,
  listeningHistoryAround,
  listeningHistoryMonths,
  listeningHistoryPlays,
  newerListeningHistory,
} from "./listeningHistory.ts";
import { endPlay, latestPlay, recordPlay, updatePlay } from "./playHistory.ts";
import { removePlays, restorePlays } from "./playRemovals.ts";
import * as schema from "./schema.ts";
import {
  addMissingSong,
  addTrack,
  migrateTestDatabase,
  openTestDatabase,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";
import { playedRecordingKeys } from "./playHistory.ts";
import { listeningSums, songTotalsDrift, rebuildSongTotals } from "./playTotals.ts";
import { songListening, trackPlayTotals, creditedPlayTotals } from "./stats.ts";
import { mixHistoryPage } from "./mixInputs.ts";
import { selectUnpushed } from "./syncRows.ts";
import { deleteTracksById } from "./tracks.ts";

const play = (trackId: number, startedAt: number, counted = true): PlayEvent => ({
  trackId: String(trackId),
  startedAt,
  counted,
  listenedMs: counted ? 20_000 : 0,
  durationMs: 180_000,
  endReason: "interrupted",
  context: null,
  source: "phone",
});

test("a missing song keeps its Library identity for the usual download and menu actions", async () => {
  const db = await openTestDatabase();
  const track = addMissingSong(db, {
    title: "Missing song",
    artist: "Radiohead",
    album: "OK Computer",
  });
  recordPlay(db, play(track, 1000));
  const row = listeningHistory(db).rows[0]!;
  assert.equal(row.snapshot.title, "Missing song");
  assert.equal(row.listenedMs, 20_000, "a partial play contributes only the time heard");
  assert.equal(row.song?.id, track);
  assert.equal(row.song?.path, null);
});

test("history pages counted plays with stable ties, excluding skips and imported dates", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Airbag" });
  db.run(sql`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x + 1 FROM n WHERE x < 10000)
    INSERT INTO play_events (track_id, started_at, listened_ms, counted, end_reason)
    SELECT ${track}, x / 3, 20000, 1, 'stopped' FROM n`);
  recordPlay(db, play(track, 20_000, false));
  const imported = recordPlay(db, play(track, 30_000));
  db.update(schema.playEvents)
    .set({ importedFrom: "blackplayer" })
    .where(eq(schema.playEvents.id, imported))
    .run();
  const current = recordPlay(db, play(track, 40_000));
  const head = traceQueries(db, () => latestListeningHistory(db));
  assert.equal(head.result?.id, current);
  assert.ok(head.queries.every(({ rows }) => rows <= 1));
  assert.ok(
    head.queries.some(({ plan }) => plan.some((step) => step.includes("play_events_history_idx"))),
  );
  const { result: first, queries } = traceQueries(db, () => listeningHistory(db));
  assert.equal(first.rows.length, 50);
  assert.equal(first.rows[0]?.id, current);
  assert.deepEqual(head.result, first.rows[0]);
  assert.ok(queries.every(({ rows }) => rows <= 51));
  assert.ok(
    queries.some(({ plan }) => plan.some((step) => step.includes("play_events_history_idx"))),
  );
  const ids = first.rows.map(({ id }) => id);
  let cursor = first.next;
  while (cursor !== null) {
    const page = listeningHistory(db, cursor);
    ids.push(...page.rows.map(({ id }) => id));
    cursor = page.next;
  }
  assert.deepEqual(ids, [current, ...Array.from({ length: 10_000 }, (_, i) => 10_000 - i)]);
});

test("a counted play keeps its start-time metadata after retagging and removing its song", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    artworkHash: "ok",
  });
  const id = recordPlay(db, play(track, 1000, false));
  assert.equal(listeningHistory(db).rows.length, 0);
  db.update(schema.tracks)
    .set({ title: "Retagged", artistCredit: "Changed" })
    .where(eq(schema.tracks.id, track))
    .run();
  updatePlay(db, id, play(track, 1000));
  const before = listeningHistory(db).rows[0]!;
  assert.equal(before.song?.title, "Retagged");
  assert.deepEqual(before.snapshot, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    artworkPath: "/covers/ok.jpg",
    thumbPath: "/covers/ok.thumb.jpg",
  });
  deleteTracksById(db, [track]);
  db.delete(schema.albums).run();
  db.delete(schema.artists).run();
  db.delete(schema.artwork).run();
  const after = listeningHistory(db).rows[0]!;
  assert.deepEqual(after.snapshot, before.snapshot);
  assert.equal(after.song, null);
});

test("upgrading fills Library, account, retained Stats and unknown snapshots in that order", async () => {
  const db = await openTestDatabase({ through: "0038_genre_order" });
  const library = addTrack(db, {
    title: "Library title",
    artist: "Library artist",
    album: "Library album",
    artworkHash: "library",
  });
  const account = addTrack(db, {
    title: "Gone title",
    artist: "Gone artist",
    album: "Gone album",
    artworkHash: "gone",
  });
  const stats = addTrack(db, {
    title: "Also gone",
    artist: "First, Second",
    album: "Retained album",
    artworkHash: "stats",
  });
  for (const track of [library, account, stats, 999]) {
    db.run(sql`INSERT INTO play_events (track_id, started_at, listened_ms, end_reason, counted, recording_key)
      VALUES (${track}, ${track}, 20000, 'stopped', 1, ${`key-${track}`})`);
  }
  for (const track of [library, account]) {
    db.insert(schema.accountSongs)
      .values({
        recordingKey: `key-${track}`,
        song: JSON.stringify({
          title: "Account title",
          credit: "Account artist",
          album: "Account album",
        }),
        changedAt: 1,
        phoneId: "phone",
      })
      .run();
  }
  // `deleteTracksById` reads the collaborations, which come only with a later migration.
  db.run(sql`CREATE TABLE collaborations (playlist_sync_id text, owned integer)`);
  deleteTracksById(db, [account, stats]);
  db.run(sql`DROP TABLE collaborations`);
  await migrateTestDatabase(db);
  const snapshots = listeningHistory(db).rows.map(({ snapshot }) => snapshot);
  assert.deepEqual(snapshots, [
    { title: "Unknown song", artist: "", album: null, artworkPath: null, thumbPath: null },
    {
      title: "Unknown song",
      artist: "First, Second",
      album: "Retained album",
      artworkPath: "/covers/stats.jpg",
      thumbPath: "/covers/stats.thumb.jpg",
    },
    {
      title: "Account title",
      artist: "Account artist",
      album: "Account album",
      artworkPath: "/covers/gone.jpg",
      thumbPath: "/covers/gone.thumb.jpg",
    },
    {
      title: "Library title",
      artist: "Library artist",
      album: "Library album",
      artworkPath: "/covers/library.jpg",
      thumbPath: "/covers/library.thumb.jpg",
    },
  ]);
});

const streamedSong = {
  videoId: "history-video",
  title: "Airbag",
  artists: ["Radiohead", "Guest"],
  album: "OK Computer",
  durationMs: 180_000,
  artworkUrl: "https://i.ytimg.com/cover.jpg",
  explicit: false,
  albumId: "MPREb_album",
};

test("a streamed play saves progress, its queue snapshot and recording identity without a Library track", async () => {
  const db = await openTestDatabase();
  const started = { ...play(1, 1000, false), trackId: "yt:history-video" };
  const id = recordPlay(db, started, false, streamedSong);
  assert.equal(listeningHistory(db).rows.length, 0);
  const counted = { ...started, listenedMs: 15_001, counted: true };
  updatePlay(db, id, counted);
  assert.equal(latestPlay(db)?.play.trackId, "yt:history-video");
  const row = listeningHistory(db).rows[0]!;
  assert.equal(row.videoId, "history-video");
  assert.equal(row.song, null);
  assert.deepEqual(row.streamedSong, streamedSong);
  assert.equal(row.snapshot.title, "Airbag");
  assert.equal(row.snapshot.artworkUrl, "https://i.ytimg.com/cover.jpg");
  // albumKey(title, first artist), then normalized song title, with no track number.
  assert.equal(row.recordingKey, "ok computer\u001fradiohead\u001fairbag");
  endPlay(db, id, { ...counted, endReason: "skipped" });
  assert.equal(latestPlay(db), null);
  assert.deepEqual(listeningHistory(db).rows[0]?.snapshot, row.snapshot);
});

test("streamed starts, progress and ends leave the Library-only consumers unchanged", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Library song" });
  const id = recordPlay(db, play(track, 1000));
  endPlay(db, id, { ...play(track, 1000), endReason: "completed" });
  const existing = () => ({
    // Most Played, the listening totals and playlist recency count streamed plays
    // (streamedCounts.test.ts), and so do Recaps (recapPlays.test.ts), the Taste
    // profile (taste.test.ts), Discover's mix inputs (mixInputs.test.ts) and the
    // artist graph (artistGraph.test.ts).
    listening: songListening(db),
    songs: trackPlayTotals(db, { from: null, to: 100_000 }),
    artists: creditedPlayTotals(db, { from: 0, to: 100_000 }),
    mixes: mixHistoryPage(db, 0),
    keys: playedRecordingKeys(db),
  });
  const before = existing();
  const stream = {
    ...play(track, 2000, false),
    trackId: "yt:history-video",
    context: { kind: "playlist", id: "22" },
  };
  const streamedId = recordPlay(db, stream, false, streamedSong);
  assert.deepEqual(existing(), before);
  updatePlay(db, streamedId, { ...stream, counted: true, listenedMs: 20_000 });
  assert.deepEqual(existing(), before);
  endPlay(db, streamedId, { ...stream, counted: true, listenedMs: 25_000, endReason: "completed" });
  assert.deepEqual(existing(), before);
  assert.deepEqual(songTotalsDrift(db), []);
  rebuildSongTotals(db);
  assert.deepEqual(existing(), before);
});

test("earlier streamed rows resolve to a downloaded Library file by video id, keeping their snapshots", async () => {
  const db = await openTestDatabase();
  recordPlay(db, { ...play(1, 1000), trackId: "yt:history-video" }, false, streamedSong);
  const original = listeningHistory(db).rows[0]!;
  const downloaded = addTrack(db, { title: "Airbag (retagged)" });
  db.update(schema.tracks)
    .set({ videoId: streamedSong.videoId })
    .where(eq(schema.tracks.id, downloaded))
    .run();
  const row = listeningHistory(db).rows[0]!;
  assert.equal(row.song?.id, downloaded);
  assert.ok(row.song?.path);
  assert.deepEqual(row.snapshot, original.snapshot);
  // Downloaded, its streamed play is the Library song's.
  assert.equal(listeningSums(db).countedPlays, 1);
  assert.equal(listeningSums(db).songsListened, 1);
});

test("upgrading preserves Library history, ids, snapshots, sync flags and totals before recording streams", async () => {
  const db = await openTestDatabase({ through: "0039_listening_history" });
  const track = addTrack(db, { title: "Existing song" });
  db.run(sql`INSERT INTO play_events (id, track_id, started_at, snapshot, listened_ms, end_reason, counted, sync_id, pushed, ongoing)
    VALUES (50, ${track}, 1000, '{"title":"Old title","artist":"Artist","album":null,"artworkPath":null,"thumbPath":null}', 20000, 'interrupted', 1, 'kept-sync-id', 1, 1)`);
  // The row above's totals, which the upgrade keeps.
  const before = { listenedMs: 20_000, countedPlays: 1, songsListened: 1, lastPlayedAt: 1000 };
  await migrateTestDatabase(db);
  assert.deepEqual(listeningSums(db), before);
  assert.equal(listeningHistory(db).rows[0]?.id, 50);
  assert.equal(listeningHistory(db).rows[0]?.snapshot.title, "Old title");
  assert.equal(latestPlay(db)?.id, 50);
  assert.deepEqual(selectUnpushed(db, 100, () => null).rows.plays, []);
  const id = recordPlay(
    db,
    { ...play(track, 2000), trackId: "yt:history-video" },
    false,
    streamedSong,
  );
  assert.ok(id > 50);
  assert.deepEqual(listeningSums(db), {
    // The streamed song is a second song listened.
    listenedMs: 40_000,
    countedPlays: 2,
    songsListened: 2,
    lastPlayedAt: 2000,
  });
  assert.deepEqual(songTotalsDrift(db), []);
});

test("mixed history keeps streamed and Library rows in stable time order across pages", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Library song" });
  const expected = [];
  for (let i = 0; i < 60; i++) {
    const streamed = i % 2 === 0;
    expected.unshift(
      recordPlay(
        db,
        {
          ...play(track, Math.floor(i / 3)),
          trackId: streamed ? "yt:history-video" : String(track),
        },
        false,
        streamed ? streamedSong : undefined,
      ),
    );
  }
  const { result: first, queries } = traceQueries(db, () => listeningHistory(db));
  assert.equal(first.rows.length, 50);
  assert.ok(queries.every(({ rows }) => rows <= 51));
  const second = listeningHistory(db, first.next!);
  assert.deepEqual(
    [...first.rows, ...second.rows].map(({ id }) => id),
    expected,
  );
  assert.equal(second.next, null);
  assert.equal(first.rows[0]?.streamedSong, null);
  assert.equal(first.rows[1]?.streamedSong?.videoId, "history-video");
});

test("totals stay correct when an event changes between Library and video identity or is removed", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Library song" });
  const id = recordPlay(db, play(track, 1000));
  db.update(schema.playEvents)
    .set({ trackId: null, videoId: "converted" })
    .where(eq(schema.playEvents.id, id))
    .run();
  assert.equal(listeningSums(db).countedPlays, 1);
  assert.equal(listeningSums(db).songsListened, 1);
  assert.deepEqual(songTotalsDrift(db), []);
  db.update(schema.playEvents)
    .set({ trackId: track, videoId: null })
    .where(eq(schema.playEvents.id, id))
    .run();
  assert.equal(listeningSums(db).countedPlays, 1);
  assert.deepEqual(songTotalsDrift(db), []);
  const stream = recordPlay(
    db,
    { ...play(track, 2000), trackId: "yt:history-video" },
    false,
    streamedSong,
  );
  db.delete(schema.playEvents).where(eq(schema.playEvents.id, stream)).run();
  assert.equal(listeningSums(db).countedPlays, 1);
  db.delete(schema.playEvents).where(eq(schema.playEvents.id, id)).run();
  assert.equal(listeningSums(db).countedPlays, 0);
  assert.deepEqual(songTotalsDrift(db), []);
});

/** A Library play and a streamed one, both ended and pushed. */
const seedPushedPlays = (db: TestDatabase): void => {
  const track = addTrack(db, { title: "Library song" });
  const library = play(track, 1000);
  endPlay(db, recordPlay(db, library), library);
  const stream = { ...play(track, 2000), trackId: "yt:history-video" };
  endPlay(db, recordPlay(db, stream, false, streamedSong), stream);
  // Pushed as that Wave did: today's sync reads tables a 0040 database doesn't have yet.
  db.run(sql`UPDATE play_events SET pushed = 1`);
};

/**
 * [table]'s rows as stored, in id order, with only [columns] (every one, when not given): what
 * any schema can read, so a database before and after an upgrade can be compared.
 */
const rawRows = (
  db: TestDatabase,
  table: string,
  columns?: readonly string[],
): Record<string, unknown>[] =>
  db
    .all<Record<string, unknown>>(sql.raw(`SELECT * FROM ${table} ORDER BY id`))
    .map((row) =>
      columns === undefined ? row : Object.fromEntries(columns.map((name) => [name, row[name]])),
    );

test("the snapshot-sync upgrade preserves Library and streamed history and their pushed flags", async () => {
  const db = await openTestDatabase({ through: "0040_streamed_plays" });
  seedPushedPlays(db);
  // The rows as the 0040 database holds them: the upgrade leaves every one of them alone.
  const before = Object.fromEntries(
    ["play_events", "tracks"].map((table) => [table, rawRows(db, table)]),
  );
  await migrateTestDatabase(db);
  for (const [table, rows] of Object.entries(before)) {
    const columns = Object.keys(rows[0] ?? {}).filter(
      // 0052 asks the next scan to read every file again; 0086 drops `play_events.album_id`.
      (name) =>
        !(table === "tracks" && name === "modified_at") &&
        !(table === "play_events" && name === "album_id"),
    );
    assert.deepEqual(
      rawRows(db, table, columns),
      rows.map((row) => Object.fromEntries(columns.map((name) => [name, row[name]]))),
      table,
    );
  }
  // And today's history reads them as it reads the same plays recorded today.
  const current = await openTestDatabase();
  seedPushedPlays(current);
  assert.deepEqual(listeningHistory(db), listeningHistory(current));
  assert.deepEqual(selectUnpushed(db, 100, () => null).rows.plays, []);
  assert.deepEqual(songTotalsDrift(db), []);
});

test("history search pages all saved snapshots, including removed songs beyond loaded pages", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Déjà Vu", artist: "Beyoncé", album: "Live" });
  const ids: number[] = [];
  for (let i = 0; i < 63; i++) ids.unshift(recordPlay(db, play(track, Math.floor(i / 3))));
  db.update(schema.tracks).set({ title: "New title", artistCredit: "Changed" }).run();
  deleteTracksById(db, [track]);
  const other = addTrack(db, { title: "Unrelated" });
  for (let i = 0; i < 130; i++) recordPlay(db, play(other, 1000 + i));
  recordPlay(db, play(other, 9999, false));
  const imported = recordPlay(db, play(other, 9999));
  db.update(schema.playEvents)
    .set({ importedFrom: "blackplayer" })
    .where(eq(schema.playEvents.id, imported))
    .run();
  const first = listeningHistory(db, undefined, "beyo deja");
  assert.deepEqual(
    first.rows.map((row) => row.id),
    ids.slice(0, 50),
  );
  assert.ok(first.rows.every((row) => row.song === null));
  assert.ok(first.next);
  const second = listeningHistory(db, first.next, "beyo deja");
  assert.deepEqual(
    second.rows.map((row) => row.id),
    ids.slice(50),
  );
  assert.equal(second.next, null);
  assert.equal(listeningHistory(db, undefined, "live").rows.length, 50);
  assert.equal(listeningHistory(db, undefined, "New title").rows.length, 0);
  assert.equal(listeningHistory(db, undefined, "zzz").next, null);
  assert.deepEqual(listeningHistory(db, undefined, ""), listeningHistory(db));
  assert.deepEqual(listeningHistory(db, undefined, "---"), listeningHistory(db));
});

test("a moment opens centred on its play and pages newer and older plays from there", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Airbag" });
  // Three plays share each start time, so the window and its pages must keep tied ids in order.
  db.run(sql`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x + 1 FROM n WHERE x < 300)
    INSERT INTO play_events (track_id, started_at, listened_ms, counted, end_reason)
    SELECT ${track}, x / 3, 20000, 1, 'stopped' FROM n`);
  const skipped = recordPlay(db, play(track, 50, false));
  const all = Array.from({ length: 300 }, (_, i) => 300 - i);
  const { result: moment, queries } = traceQueries(db, () => listeningHistoryAround(db, 150));
  assert.ok(queries.every(({ rows }) => rows <= 51));
  const at = moment.rows.findIndex((row) => row.id === 150);
  assert.equal(at, 25);
  assert.deepEqual(
    moment.rows.map(({ id }) => id),
    all.slice(all.indexOf(150) - 25, all.indexOf(150) + 25),
  );
  const ids = moment.rows.map(({ id }) => id);
  for (let older = moment.next; older !== null;) {
    const page = listeningHistory(db, older);
    ids.push(...page.rows.map(({ id }) => id));
    older = page.next;
  }
  for (let newer = moment.newer; newer !== null;) {
    const page = newerListeningHistory(db, newer);
    assert.equal(page.rows.length <= 50, true);
    ids.unshift(...page.rows.map(({ id }) => id));
    newer = page.newer;
  }
  assert.deepEqual(ids, all);
  // The newest page and older pages start at the head: nothing newer to read.
  assert.equal(listeningHistory(db).newer, null);
  // Near the newest play the window starts at the head.
  const top = listeningHistoryAround(db, 299);
  assert.equal(top.newer, null);
  assert.deepEqual(
    top.rows.slice(0, 3).map(({ id }) => id),
    [300, 299, 298],
  );
  // A play that isn't in history opens the newest page.
  assert.deepEqual(listeningHistoryAround(db, skipped), listeningHistory(db));
  assert.deepEqual(listeningHistoryAround(db, 9999), listeningHistory(db));
});

test("plays Undo brings back are read by their ids alone, however many", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Airbag" });
  const ids = Array.from({ length: 1200 }, (_, i) => recordPlay(db, play(track, i)));
  const skipped = recordPlay(db, play(track, 5000, false));
  removePlays(db, ids, 1);
  assert.deepEqual(listeningHistoryPlays(db, ids), [], "a removed play isn't in history");
  restorePlays(db, ids, 2);
  const back = listeningHistoryPlays(db, [...ids, skipped]);
  assert.deepEqual(new Set(back.map((row) => row.id)), new Set(ids));
  assert.equal(back.length, ids.length);
  assert.deepEqual(
    listeningHistoryPlays(db, ids.slice(-50)),
    listeningHistory(db).rows,
    "as the page reads them",
  );
});

test("the months are those with plays history lists, newest first, each with its latest play (#2665)", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Airbag" });
  assert.deepEqual(listeningHistoryMonths(db), []);
  const at = (month: number, day: number, hour = 12) =>
    new Date(2026, month - 1, day, hour).getTime();
  recordPlay(db, play(track, at(3, 31, 23)));
  const march = recordPlay(db, play(track, at(4, 1, 0) - 1));
  recordPlay(db, play(track, at(5, 10), false));
  const imported = recordPlay(db, play(track, at(6, 10)));
  db.update(schema.playEvents)
    .set({ importedFrom: "blackplayer" })
    .where(eq(schema.playEvents.id, imported))
    .run();
  const first = recordPlay(db, play(track, at(8, 1, 0)));
  // Two plays that started together: the later one, as the page orders them.
  recordPlay(db, play(track, at(9, 2)));
  const september = recordPlay(db, play(track, at(9, 2)));
  const months = () =>
    listeningHistoryMonths(db).map(({ start, latestPlayId }) => [
      new Date(start).getMonth() + 1,
      latestPlayId,
    ]);
  assert.deepEqual(months(), [
    [9, september],
    [8, first],
    [3, march],
  ]);
  // The only play of August removed takes the month with it, and Undo brings it back.
  const removed = removePlays(db, [first, march], at(10, 1));
  assert.deepEqual(months(), [
    [9, september],
    [3, march - 1],
  ]);
  restorePlays(db, removed, at(10, 2));
  assert.deepEqual(months(), [
    [9, september],
    [8, first],
    [3, march],
  ]);
  // Opened from there, the history starts with that play in it, as Go to this moment does.
  assert.ok(listeningHistoryAround(db, first).rows.some(({ id }) => id === first));
});

test("reading the months follows the index, whatever the history's length (#2665)", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Airbag" });
  // 10,000 plays, one every 3 hours: about 41 months.
  const start = new Date(2023, 0, 1).getTime();
  db.run(sql`WITH RECURSIVE n(x) AS (VALUES(0) UNION ALL SELECT x + 1 FROM n WHERE x < 9999)
    INSERT INTO play_events (track_id, started_at, listened_ms, counted, end_reason)
    SELECT ${track}, ${start} + x * 10800000, 20000, 1, 'stopped' FROM n`);
  const { result, queries } = traceQueries(db, () => listeningHistoryMonths(db));
  assert.ok(result.length >= 41 && result.length <= 42);
  assert.equal(queries.length, 2);
  for (const { plan } of queries) {
    const steps = plan.filter((step) => step.includes("play_events"));
    assert.ok(steps.length > 0);
    assert.ok(
      steps.every((step) => step.includes("play_events_history_idx")),
      steps.join("\n"),
    );
    assert.ok(!plan.some((step) => step.includes("TEMP B-TREE")), plan.join("\n"));
  }
  const months = queries.at(-1)!.plan.filter((step) => step.includes("play_events"));
  assert.ok(
    months.every((step) => step.includes("started_at>? AND started_at<?")),
    months.join("\n"),
  );
});
