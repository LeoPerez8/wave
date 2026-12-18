import assert from "node:assert/strict";
import { test } from "node:test";
import { writePlaylistYtSong } from "@wave/core";
import { sql } from "drizzle-orm";
import { openTestDatabase, migrateTestDatabase } from "./testDatabase.ts";
import { playedArtistTotals } from "./playedEntities.ts";
import { recordPlay } from "./playHistory.ts";
import { selectKnownVideos } from "./mixKnown.ts";
import { playEvents } from "./schema.ts";

test("upgrade recovers only missing streams and credits an artist outside the Library", async () => {
  const db = await openTestDatabase({ through: "0083_release_answers" });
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
  db.run(
    sql`INSERT INTO streamed_songs VALUES ('video', ${writePlaylistYtSong(song)}, 3, 100, 300)`,
  );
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
  const imports = db
    .select()
    .from(playEvents)
    .all()
    .filter((row) => row.importedFrom === "streamed-counter");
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
