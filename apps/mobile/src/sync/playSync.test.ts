import assert from "node:assert/strict";
import { test } from "node:test";
import {
  availableRecaps,
  recap,
  recapWindow,
  recordingKey,
  syncTriggers,
  type PlayEvent,
  type RecapPeriod,
  type YtAlbumSong,
  writePlaylistYtSong,
} from "@wave/core";
import { eq, sql } from "drizzle-orm";

import { harness, pullAll, push } from "../../../sync/src/testing.ts";
import { creditSplits } from "@wave/client/db/credits";
import { endPlay, recordPlay } from "@wave/client/db/playHistory";
import { removePlays, restorePlays } from "@wave/client/db/playRemovals";
import { listeningHistory } from "@wave/client/db/listeningHistory";
import {
  addTrack,
  migrateTestDatabase,
  openTestDatabase,
  reopenTestDatabase,
  type TestDatabase,
} from "@wave/client/testing";
import { deleteTracksById } from "@wave/client/db/tracks";
import * as schema from "@wave/client/db/schema";
import { saveImportedPlays } from "@wave/client/db/blackPlayer";
import { syncCycle, type SyncTransport } from "@wave/client/sync/syncCycle";
import { fakeClock } from "../../../../packages/core/src/testSyncClock.ts";
import { joinAccount, selectUnpushed } from "@wave/client/db/syncRows";
import { countedListening, songPlayTotals } from "@wave/client/db/stats";
import { playedArtistTotals, playedEntityTotals, recapPlays } from "@wave/client/db/playedEntities";

const SONG: YtAlbumSong = {
  videoId: "history-video",
  title: "Airbag",
  artists: ["Radiohead"],
  album: "OK Computer",
  durationMs: 284_000,
  artworkUrl: "https://i.ytimg.com/vi/history-video/hqdefault.jpg",
  explicit: false,
  albumId: null,
};

const PLAY: PlayEvent = {
  trackId: "yt:history-video",
  startedAt: 1_792_929_600_000,
  listenedMs: 25_000,
  durationMs: 284_000,
  counted: true,
  endReason: "stopped",
  context: { kind: "playlist", id: "night" },
  source: "phone",
};

const account = async () => {
  const service = await harness();
  const session = await service.signIn();
  const transport: SyncTransport = {
    request: async (method, path, body) => {
      const response = await service.request(method, path, {
        session,
        ...(body === null ? {} : { body, headers: { "content-type": "application/json" } }),
      });
      return { status: response.status, body: await response.text() };
    },
  };
  return { service, session, transport };
};

const phone = async (transport: SyncTransport, existing?: TestDatabase) => {
  const db = existing ?? (await openTestDatabase());
  let historyChanges = 0;
  const sync = (songsChanged = false, to = transport) =>
    syncCycle({
      db,
      splits: creditSplits(),
      transport: to,
      account: "ana@example.com",
      preferences: { value: () => null, apply: () => {} },
      now: () => 1_792_929_700_000,
      songsChanged,
      wait: async () => {},
      historyChanged: () => historyChanges++,
    });
  return { db, sync, historyChanges: () => historyChanges };
};

test("pulled desktop plays survive reopening and count in History, Stats and Recap once", async () => {
  const { service, session, transport } = await account();
  const b = await phone(transport);
  const track = addTrack(b.db, { title: "Airbag", artist: "Radiohead", album: "OK Computer" });
  const songId = recordingKey({
    title: "Airbag",
    album: "OK Computer",
    albumArtist: "Radiohead",
    discNumber: null,
    trackNumber: null,
  });
  const period: RecapPeriod = { kind: "month", year: 2026, month: 9 };
  const desktop: PlayEvent = { ...PLAY, source: "desktop", listenedMs: 360_000 };
  const rows = Array.from({ length: 40 }, (_, i) => ({
    id: `desktop-device:${i}`,
    songId,
    startedAt: new Date(2026, 8, 1 + (i % 28), 12).getTime() + i,
    listenedMs: desktop.listenedMs,
    durationMs: 360_000,
    endReason: "completed",
    counted: true,
    contextType: "album",
    contextId: "OK Computer",
    source: desktop.source,
    importedFrom: null,
    snapshot: {
      title: "Airbag",
      artist: "Radiohead",
      album: "OK Computer",
      artworkPath: null,
      thumbPath: null,
    },
  }));
  await push(service, session, {
    plays: [
      ...rows,
      {
        ...rows[0],
        id: "desktop-device:skip",
        counted: false,
        listenedMs: 5_000,
        endReason: "skipped",
      },
    ],
  });
  assert.equal((await b.sync()).pulled.plays, true);
  const replay: SyncTransport = {
    request: (method, path, body) =>
      transport.request(method, method === "GET" ? "/v1/pull?since=0" : path, body),
  };
  assert.equal((await b.sync(false, replay)).pulled.plays, false);

  const db = await reopenTestDatabase(b.db);
  const history = listeningHistory(db).rows;
  assert.equal(history.length, 40);
  assert.ok(history.every((row) => row.song?.id === track && row.snapshot.title === "Airbag"));
  const window = recapWindow(period);
  assert.deepEqual(
    songPlayTotals(db, window).map((row) => [row.song, row.countedPlays, row.listenedMs]),
    [[{ kind: "library", id: track }, 40, 14_400_000]],
  );
  const stats = playedEntityTotals(db, window);
  assert.deepEqual(
    stats.artists.map((row) => [row.item.name, row.countedPlays]),
    [["Radiohead", 40]],
  );
  assert.deepEqual(
    stats.albums.map((row) => [row.item.title, row.countedPlays]),
    [["OK Computer", 40]],
  );
  const listening = countedListening(db);
  assert.deepEqual(availableRecaps(listening, new Date(2026, 9, 1).getTime()), [period]);
  const shown = recap({ period, listening, ...recapPlays(db, window) });
  assert.equal(shown.minutesListened, 240);
  assert.deepEqual(
    shown.topSongs.map((row) => [row.id, row.countedPlays]),
    [[track, 40]],
  );
  joinAccount(db, "another@example.com");
  const kept = selectUnpushed(db, 100, () => null).rows.plays;
  assert.equal(kept.length, 41);
  assert.ok(kept.every((row) => row.source === "desktop"));
  service.db.close();
});

test("a finished streamed play reaches the service with its recording key, snapshot and portable cover", async () => {
  const { service, session, transport } = await account();
  const a = await phone(transport);
  const id = recordPlay(a.db, PLAY, false, SONG);
  await a.sync();
  assert.equal((await pullAll(service, session)).plays.length, 0);

  endPlay(a.db, id, PLAY);
  assert.equal((await a.sync()).pushed, 1);
  const stored = (await pullAll(service, session)).plays;
  assert.equal(stored.length, 1);
  assert.equal(stored[0]?.songId, "ok computer\u001fradiohead\u001fairbag");
  assert.equal(stored[0]?.videoId, "history-video");
  assert.equal(stored[0]?.startedAt, 1_792_929_600_000);
  assert.deepEqual(stored[0]?.snapshot, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    artworkPath: "https://i.ytimg.com/vi/history-video/hqdefault.jpg",
    thumbPath: "https://i.ytimg.com/vi/history-video/hqdefault.jpg",
  });
  assert.equal((await a.sync()).pushed, 0);
  service.db.close();
});

test("another phone keeps an unmatched streamed play in history immediately and merges repeat pulls by id", async () => {
  const { service, transport } = await account();
  const a = await phone(transport);
  endPlay(a.db, recordPlay(a.db, PLAY, false, SONG), PLAY);
  await a.sync();

  const b = await phone(transport);
  assert.equal((await b.sync()).pulled.plays, true);
  const rows = listeningHistory(b.db).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.startedAt, 1_792_929_600_000);
  assert.equal(rows[0]?.videoId, "history-video");
  assert.equal(rows[0]?.song, null);
  assert.deepEqual(rows[0]?.snapshot, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    artworkPath: null,
    thumbPath: null,
    artworkUrl: "https://i.ytimg.com/vi/history-video/hqdefault.jpg",
  });
  assert.deepEqual(rows[0]?.streamedSong, SONG);
  assert.equal(b.historyChanges(), 1);
  const replay: SyncTransport = {
    request: (method, path, body) =>
      transport.request(method, method === "GET" ? "/v1/pull?since=0" : path, body),
  };
  const again = await b.sync(false, replay);
  assert.equal(again.pulled.plays, false);
  assert.equal(again.pushed, 0);
  assert.deepEqual(listeningHistory(b.db).rows, rows);
  assert.equal(b.historyChanges(), 1);
  service.db.close();
});

test("a Library play without an account song shows from its snapshot until the file arrives", async () => {
  const { service, session, transport } = await account();
  const a = await phone(transport);
  const track = addTrack(a.db, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    durationMs: 284_000,
    artworkHash: "ok",
  });
  const play = { ...PLAY, trackId: String(track) };
  endPlay(a.db, recordPlay(a.db, play), play);
  deleteTracksById(a.db, [track]);
  await a.sync();
  const stored = await pullAll(service, session);
  assert.equal(stored.songs.length, 0);
  assert.deepEqual(stored.plays[0]?.snapshot, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    artworkPath: null,
    thumbPath: null,
  });

  const b = await phone(transport);
  assert.equal((await b.sync()).pulled.plays, true);
  const before = listeningHistory(b.db).rows;
  assert.equal(before.length, 1);
  assert.equal(before[0]?.snapshot.title, "Airbag");
  assert.equal(before[0]?.song, null);
  assert.equal(before[0]?.streamedSong, null);
  assert.equal(before[0]?.videoId, null);
  assert.equal((await b.sync()).pushed, 0);

  const arrived = addTrack(b.db, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    durationMs: 284_000,
  });
  await b.sync(true);
  const after = listeningHistory(b.db).rows;
  assert.equal(after.length, 1);
  assert.equal(after[0]?.id, before[0]?.id);
  assert.equal(after[0]?.song?.id, arrived);
  assert.equal(after[0]?.startedAt, 1_792_929_600_000);
  assert.equal((await pullAll(service, session)).plays.length, 1);
  service.db.close();
});

test("a pulled streamed play attaches to a Library song by recording key or video id", async () => {
  const { service, transport } = await account();
  const a = await phone(transport);
  endPlay(a.db, recordPlay(a.db, PLAY, false, SONG), PLAY);
  await a.sync();

  for (const match of ["recording key", "video id"]) {
    const b = await phone(transport);
    const track = addTrack(b.db, {
      title: match === "video id" ? "Retagged title" : "Airbag",
      artist: "Radiohead",
      album: "OK Computer",
      durationMs: 284_000,
    });
    if (match === "video id") {
      b.db
        .update(schema.tracks)
        .set({ videoId: "history-video" })
        .where(eq(schema.tracks.id, track))
        .run();
    }
    await b.sync();
    const rows = listeningHistory(b.db).rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.song?.id, track, match);
    assert.equal(rows[0]?.videoId, "history-video");
    assert.equal(rows[0]?.snapshot.title, "Airbag");
    assert.equal((await b.sync()).pushed, 0);
    deleteTracksById(b.db, [track]);
    const removed = listeningHistory(b.db).rows[0];
    assert.equal(removed?.song, null);
    assert.equal(removed?.streamedSong?.videoId, "history-video");
  }
  service.db.close();
});

test("legacy plays without new fields use this phone's song snapshot and wait only when it is unknown", async () => {
  const { service, session, transport } = await account();
  const legacy = {
    id: "legacy-play",
    songId: "ok computer\u001fradiohead\u001fairbag",
    startedAt: PLAY.startedAt,
    listenedMs: 25_000,
    durationMs: 284_000,
    endReason: "stopped",
    counted: true,
    contextType: null,
    contextId: null,
    source: "phone",
    importedFrom: null,
  };
  await push(service, session, {
    plays: [
      legacy,
      {
        ...legacy,
        id: "unknown-legacy-play",
        songId: "ok computer\u001fradiohead\u001flucky",
      },
    ],
  });
  const b = await phone(transport);
  const track = addTrack(b.db, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    artworkHash: "b-cover",
  });
  await b.sync();
  const before = listeningHistory(b.db).rows;
  assert.equal(before.length, 1);
  assert.equal(before[0]?.song?.id, track);
  assert.deepEqual(before[0]?.snapshot, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    artworkPath: "/covers/b-cover.jpg",
    thumbPath: "/covers/b-cover.thumb.jpg",
  });
  addTrack(b.db, { title: "Lucky", artist: "Radiohead", album: "OK Computer" });
  await b.sync(true);
  assert.deepEqual(
    listeningHistory(b.db)
      .rows.map((row) => row.snapshot.title)
      .toSorted(),
    ["Airbag", "Lucky"],
  );
  service.db.close();
});

test("an upgrade pushes migrated snapshots but leaves already stored play ids alone", async () => {
  const { service, session, transport } = await account();
  const db = await openTestDatabase({ through: "0038_genre_order" });
  const track = addTrack(db, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    artworkHash: "old-cover",
  });
  // Joined by a Wave from before the follow tables, as that Wave's join left it.
  db.run(sql`UPDATE sync_state SET account = 'ana@example.com', cursor = NULL WHERE id = 1`);
  db.run(sql`INSERT INTO play_events (track_id, started_at, listened_ms, duration_ms,
    end_reason, counted, recording_key, sync_id, pushed, ongoing)
    VALUES (${track}, ${PLAY.startedAt}, 25000, 284000, 'stopped', 1,
      'ok computer' || char(31) || 'radiohead' || char(31) || 'airbag', 'already-pushed', 1, 0),
      (${track}, ${PLAY.startedAt + 1000}, 25000, 284000, 'stopped', 1,
      'ok computer' || char(31) || 'radiohead' || char(31) || 'airbag', 'waiting', 0, 0)`);
  await push(service, session, {
    plays: [
      {
        id: "already-pushed",
        songId: "ok computer\u001fradiohead\u001fairbag",
        startedAt: PLAY.startedAt,
        listenedMs: 25000,
        durationMs: 284000,
        endReason: "stopped",
        counted: true,
        contextType: null,
        contextId: null,
        source: "phone",
        importedFrom: null,
      },
    ],
  });
  await migrateTestDatabase(db);
  const sentIds: string[] = [];
  const observed: SyncTransport = {
    request: (method, path, body) => {
      if (method === "POST" && body !== null) {
        for (const play of JSON.parse(body).plays ?? []) sentIds.push(play.id);
      }
      return transport.request(method, path, body);
    },
  };
  const a = await phone(observed, db);
  await a.sync();
  assert.deepEqual(sentIds, ["waiting"]);
  const stored = (await pullAll(service, session)).plays;
  assert.equal(stored.find((row) => row.id === "already-pushed")?.snapshot, null);
  assert.deepEqual(stored.find((row) => row.id === "waiting")?.snapshot, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    artworkPath: null,
    thumbPath: null,
  });
  assert.equal((await a.sync()).pushed, 0);
  service.db.close();
});

test("newly imported plays also send a snapshot and keep their import origin", async () => {
  const { service, session, transport } = await account();
  const a = await phone(transport);
  const track = addTrack(a.db, { title: "Airbag", artist: "Radiohead", album: "OK Computer" });
  saveImportedPlays(a.db, [{ trackId: track, startedAt: PLAY.startedAt }]);
  await a.sync();
  const stored = (await pullAll(service, session)).plays;
  assert.equal(stored.length, 1);
  assert.equal(stored[0]?.importedFrom, "blackplayer");
  assert.deepEqual(stored[0]?.snapshot, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    artworkPath: null,
    thumbPath: null,
  });
  service.db.close();
});

test("plays recovered from the old counter go up as plain plays and come back recovered on another phone", async () => {
  const { service, session, transport } = await account();
  const old = await openTestDatabase({ through: "0083_release_answers" });
  old.run(sql`INSERT INTO streamed_songs VALUES
    (${SONG.videoId}, ${writePlaylistYtSong(SONG)}, 2, ${PLAY.startedAt}, ${PLAY.startedAt + 1})`);
  await migrateTestDatabase(old);
  const a = await phone(transport, old);
  assert.equal((await a.sync()).pushed, 2);
  const stored = (await pullAll(service, session)).plays;
  assert.deepEqual(
    stored.map((play) => [play.id.startsWith("streamed-counter:"), play.importedFrom]),
    [
      [true, null],
      [true, null],
    ],
  );

  const b = await phone(transport);
  await b.sync();
  const pulled = b.db.select().from(schema.playEvents).all();
  assert.deepEqual(
    pulled.map((play) => play.importedFrom),
    ["streamed-counter", "streamed-counter"],
  );
  assert.equal(
    playedArtistTotals(b.db, { from: null, to: PLAY.startedAt + 10 })[0]?.countedPlays,
    2,
  );
  service.db.close();
});

test("a pulled streamed collaboration keeps its artists for playback and song actions", async () => {
  const { service, transport } = await account();
  const a = await phone(transport);
  const collaboration = { ...SONG, artists: ["Ariana Grande", "Doja Cat"] };
  endPlay(a.db, recordPlay(a.db, PLAY, false, collaboration), PLAY);
  await a.sync();
  const b = await phone(transport);
  await b.sync();
  const row = listeningHistory(b.db).rows[0];
  assert.equal(row?.snapshot.artist, "Ariana Grande & Doja Cat");
  assert.deepEqual(row?.streamedSong?.artists, ["Ariana Grande", "Doja Cat"]);
  service.db.close();
});

test("a play goes up in the batch after its end, and a sync that didn't finish loses none", async () => {
  const { service, session, transport } = await account();
  const a = await phone(transport);
  let online = false;
  const offline: SyncTransport = {
    request: async () => {
      throw Object.assign(new Error("offline"), { code: "ERR_WAVE_OFFLINE" });
    },
  };
  const { clock, pass } = fakeClock();
  let runs = 0;
  let last: Promise<boolean> = Promise.resolve(true);
  const triggers = syncTriggers({
    clock,
    // In the background, where play ends wait for their batch.
    inForeground: () => false,
    run: (songs) => {
      runs++;
      last = a.sync(songs, online ? transport : offline).then(
        () => true,
        () => false,
      );
      return last;
    },
  });

  const id = recordPlay(a.db, PLAY, false, SONG);
  triggers.played("started");
  await pass(10 * 60_000);
  assert.equal(runs, 0);
  endPlay(a.db, id, PLAY);
  triggers.played("ended");
  await pass(60_000);
  assert.equal(await last, false);
  assert.equal(runs, 1);
  assert.equal((await pullAll(service, session)).plays.length, 0);

  online = true;
  triggers.foreground();
  assert.equal(await last, true);
  assert.equal(runs, 2);
  const stored = (await pullAll(service, session)).plays;
  assert.equal(stored.length, 1);
  assert.equal(stored[0]?.startedAt, 1_792_929_600_000);
  service.db.close();
});

test("a removal and its Undo reach the other phone through the service, and change its history once each", async () => {
  const { service, session, transport } = await account();
  const a = await phone(transport);
  const b = await phone(transport);
  const id = recordPlay(a.db, PLAY, false, SONG);
  endPlay(a.db, id, PLAY);
  await a.sync();
  await b.sync();
  assert.equal(listeningHistory(b.db).rows.length, 1);
  const heard = b.historyChanges();

  removePlays(a.db, [id], 1_792_929_650_000);
  await a.sync();
  assert.equal((await b.sync()).pulled.playRemovals, true);
  assert.equal(b.historyChanges(), heard + 1);
  assert.deepEqual(listeningHistory(b.db).rows, []);
  const held = await pullAll(service, session);
  assert.deepEqual([held.plays.length, held.playRemovals.length], [1, 1]);

  restorePlays(a.db, [id], 1_792_929_660_000);
  await a.sync();
  assert.equal((await b.sync()).pulled.playRemovals, true);
  assert.equal(b.historyChanges(), heard + 2);
  assert.equal(listeningHistory(b.db).rows[0]?.startedAt, PLAY.startedAt);
});
