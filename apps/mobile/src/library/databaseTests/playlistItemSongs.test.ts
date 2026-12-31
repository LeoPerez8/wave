/** The Library's opening links every playlist entry no song has yet, all of them or none. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";

import { createPlaylist } from "@wave/client/db/playlists";
import { openTestDatabase, type TestDatabase } from "@wave/client/testing";
import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));

const waiting = (db: TestDatabase) =>
  db.all<{ n: number }>(sql`SELECT count(*) AS "n" FROM playlist_items WHERE song_id IS NULL`)[0]!
    .n;

test("the Library opens with a backlog of entries linked, or, stopped half way, with none", async () => {
  const db = await openTestDatabase();
  createPlaylist(
    db,
    "Drive",
    Array.from({ length: 250 }, (_, at) => ({
      source: "stream" as const,
      song: {
        videoId: `v${at}`,
        title: `Song ${at}`,
        artists: ["Paper Kites"],
        album: "Paper Moon",
        albumId: null,
        durationMs: 200_000,
        artworkUrl: null,
        explicit: false,
      },
    })),
    1_800_000_000_000,
  );
  assert.equal(waiting(db), 250);
  db.run(sql`CREATE TEMP TRIGGER stop BEFORE UPDATE OF song_id ON main.playlist_items
    WHEN new.id > 200 BEGIN SELECT raise(ABORT, 'stopped'); END`);
  await assert.rejects(loadLibraryStore(root, db));
  assert.equal(waiting(db), 250);
  db.run(sql`DROP TRIGGER temp.stop`);
  await loadLibraryStore(root, db);
  assert.equal(waiting(db), 0);
});
