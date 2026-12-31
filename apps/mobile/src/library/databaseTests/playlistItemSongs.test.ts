/** Playlist entries no song has yet are linked in the startup upkeep, not in the Library's opening. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { createPlaylist } from "@wave/client/db/playlists";
import { openTestDatabase } from "@wave/client/testing";
import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));

test("opening the Library leaves a backlog of entries for the upkeep's short steps", async () => {
  const db = await openTestDatabase();
  createPlaylist(
    db,
    "Drive",
    Array.from({ length: 200 }, (_, at) => ({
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
  const left = () =>
    db.all<{ n: number }>(sql`SELECT count(*) AS "n" FROM playlist_items WHERE song_id IS NULL`)[0]!
      .n;
  const store = await loadLibraryStore(root, db);
  assert.equal(left(), 200);
  const steps = await Effect.runPromise(store.playlistItemSongsSteps(() => {}));
  let most = 0;
  for (let done = false, before = left(); !done; before = left()) {
    done = steps.next().done === true;
    most = Math.max(most, before - left());
  }
  assert.equal(left(), 0);
  assert.ok(most <= 25, `${most} entries in one step`);
});
