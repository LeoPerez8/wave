import assert from "node:assert/strict";
import { test } from "node:test";
import { recordingMatchTitle } from "@wave/core";
import { sql } from "drizzle-orm";
import {
  addFavoritesWithoutFile,
  selectFavoritesWithoutFile,
} from "@wave/client/db/favoritesWithoutFile";
import { selectFavoriteTrackIds } from "@wave/client/db/playHistory";
import { addMissingSong, openTestDatabase } from "@wave/client/testing";
import {
  runStreamedAction,
  streamedLibraryFacts,
  streamedSongMenu,
  streamedStarred,
  type StreamedSongPorts,
} from "./streamedSong.ts";

const song = {
  videoId: "abcdefghijk",
  title: "Song",
  artists: ["Artist"],
  album: "Album",
  albumId: "album-id",
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
  videoType: "MUSIC_VIDEO_TYPE_ATV",
} as const;

test("a playing streamed song's desktop menu still offers Favorite and Release Date", () => {
  const query = {
    from: () => query,
    leftJoin: () => query,
    orderBy: () => query,
    all: () => [],
  };
  const ports = {
    db: {
      select: () => query,
      all: () => [],
    },
    ytMusic: () => true,
    downloads: {
      yt: () => {},
      missing: () => {},
      cancel: () => {},
      retry: () => {},
      status: () => null,
      ytStatus: () => null,
    },
    queue: async () => {},
    changed: () => {},
  } as unknown as StreamedSongPorts;

  const actions = streamedSongMenu(ports, song, true).entries.map(
    (entry) => entry.action as string,
  );
  assert.ok(actions.includes("favorite"));
  assert.ok(actions.includes("releaseDate"));
  assert.ok(!actions.includes("editSong"));
});

/** A streamed song's ports on a real Library, noting every download asked for. */
const realPorts = async () => {
  const db = await openTestDatabase();
  const asked: string[] = [];
  const ports: StreamedSongPorts = {
    db,
    ytMusic: () => true,
    downloads: {
      yt: async (ids) => void asked.push(...ids),
      missing: async (ids) => void asked.push(...ids.map((id) => `missing:${id}`)),
      cancel: async (ids) => void asked.push(...ids.map((id) => `cancel:${id}`)),
      retry: async () => {},
      status: () => null,
      ytStatus: () => null,
    },
    queue: async () => {},
    changed: () => {},
  };
  return { db, asked, ports };
};

test("starring a streamed song makes a favorite without a file and downloads nothing; unstarring removes it", async () => {
  const { db, asked, ports } = await realPorts();
  const result = await runStreamedAction(ports, song, "favorite");
  assert.deepEqual(result, { kind: "favorite", on: true, count: 1 });
  assert.deepEqual(
    selectFavoritesWithoutFile(db).map((favorite) => favorite.id),
    ["yt:abcdefghijk"],
  );
  assert.equal(streamedStarred(db, song), true);
  assert.deepEqual(asked, []);
  await runStreamedAction(ports, song, "unfavorite");
  assert.deepEqual(selectFavoritesWithoutFile(db), []);
  assert.equal(streamedStarred(db, song), false);
  assert.deepEqual(asked, []);
});

test("starring a missing song stars the Library's song and asks for no download", async () => {
  const { db, asked, ports } = await realPorts();
  const id = addMissingSong(db, {
    title: "Song",
    artist: "Artist",
    album: "Album",
    durationMs: 180_000,
  });
  // As a scan files it, so a YT Music song finds it by title.
  db.run(sql`UPDATE tracks SET match_title = ${recordingMatchTitle(song.title)} WHERE id = ${id}`);
  assert.equal(streamedLibraryFacts(db, song).track?.id, id);
  await runStreamedAction(ports, song, "favorite");
  assert.deepEqual(selectFavoriteTrackIds(db), [id]);
  assert.deepEqual(selectFavoritesWithoutFile(db), []);
  assert.deepEqual(asked, []);
});

/** A song that left the Library: its star kept under its recording key, streaming its video. */
const keptUnderRecordingKey = (db: Awaited<ReturnType<typeof openTestDatabase>>) =>
  addFavoritesWithoutFile(db, [{ id: "artist|song", song: { source: "stream", song } }], 1_000);

test("a favorite kept under a recording key is starred in the streamed song's menu and unstars from it", async () => {
  const { db, asked, ports } = await realPorts();
  keptUnderRecordingKey(db);
  assert.equal(streamedStarred(db, song), true);
  const actions = streamedSongMenu(ports, song, false).entries.map((entry) => entry.action);
  assert.ok(actions.includes("unfavorite"));
  assert.ok(!actions.includes("favorite"));
  await runStreamedAction(ports, song, "unfavorite");
  assert.deepEqual(selectFavoritesWithoutFile(db), []);
  assert.equal(streamedStarred(db, song), false);
  assert.deepEqual(asked, []);
});

test("starring a song already kept under a recording key adds no second favorite", async () => {
  const { db, ports } = await realPorts();
  keptUnderRecordingKey(db);
  await runStreamedAction(ports, song, "favorite");
  assert.deepEqual(
    selectFavoritesWithoutFile(db).map((favorite) => favorite.id),
    ["artist|song"],
  );
});
