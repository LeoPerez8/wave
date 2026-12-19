import assert from "node:assert/strict";
import { test } from "node:test";
import { writePlaylistYtSong } from "@wave/core";
import { sql } from "drizzle-orm";
import { openTestDatabase, migrateTestDatabase, type TestDatabase } from "./testDatabase.ts";
import { playedArtistTotals } from "./playedEntities.ts";
import { recordPlay } from "./playHistory.ts";
import { selectKnownVideos } from "./mixKnown.ts";
import { playEvents } from "./schema.ts";

const song = {
  videoId: "video",
  title: "Airbag",
  artists: ["Radiohead"],
  album: null,
  albumId: null,
  artworkUrl: null,
  explicit: false,
  durationMs: 200000,
};

/** A phone on the Wave before the upgrade, its old counter holding [plays] of the song. */
const oldPhone = async (plays: number) => {
  const db = await openTestDatabase({ through: "0083_release_answers" });
  db.run(
    sql`INSERT INTO streamed_songs VALUES ('video', ${writePlaylistYtSong(song)}, ${plays}, 100, 300)`,
  );
  return db;
};

const recovered = (db: TestDatabase) =>
  db
    .select()
    .from(playEvents)
    .all()
    .filter((row) => row.importedFrom === "streamed-counter");

test("upgrade recovers only missing streams and credits an artist outside the Library", async () => {
  const db = await oldPhone(3);
  for (const startedAt of [50, 200])
    recordPlay(
      db,
      {
        trackId: "yt:video",
        startedAt,
        durationMs: 200000,
        listenedMs: 200000,
        counted: true,
        source: "phone",
        context: null,
        endReason: "completed",
      },
      false,
      song,
    );
  await migrateTestDatabase(db);
  await migrateTestDatabase(db);
  assert.deepEqual(db.all(sql`SELECT name FROM sqlite_master WHERE name='streamed_songs'`), []);
  assert.deepEqual(selectKnownVideos(db), ["video"]);
  const imports = recovered(db);
  assert.deepEqual(
    imports.map((row) => row.startedAt),
    [100, 300],
  );
  assert.ok(imports.every((row) => row.syncId && row.recordingKey && !row.pushed && !row.ongoing));
  for (const [from, expected] of [
    [null, 4],
    [100, 3],
  ] as const) {
    const [artist] = playedArtistTotals(db, { from, to: 400 });
    assert.equal(artist?.item.name, "Radiohead");
    assert.equal(artist?.countedPlays, expected);
  }
});

test("plays another phone recovered neither hide this phone's own nor stay unmarked", async () => {
  const db = await oldPhone(2);
  // As the Wave before the upgrade stored another phone's recovered play when it pulled it.
  db.insert(playEvents)
    .values({
      videoId: "video",
      streamedSong: song,
      startedAt: 200,
      listenedMs: 200000,
      durationMs: 200000,
      recordingKey: "\u001fradiohead\u001fairbag",
      counted: true,
      endReason: "completed",
      syncId: "streamed-counter:video:50:0",
      pushed: true,
    })
    .run();
  await migrateTestDatabase(db);
  const imports = recovered(db);
  assert.deepEqual(
    imports.map((row) => [row.syncId, row.startedAt]),
    [
      ["streamed-counter:video:50:0", 200],
      ["streamed-counter:video:100:0", 100],
      ["streamed-counter:video:100:1", 300],
    ],
  );
});

test("a phone restored from a backup taken before the upgrade recovers the same plays", async () => {
  const ids = async () => {
    const db = await oldPhone(3);
    await migrateTestDatabase(db);
    return recovered(db).map((row) => row.syncId);
  };
  assert.deepEqual(await ids(), await ids());
});
