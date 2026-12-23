/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";

import { recordingKey } from "@wave/core";
import { sql } from "drizzle-orm";

import { claimAccountSongsSteps } from "./claimAccountSongs.ts";
import { creditSplits } from "./credits.ts";
import { addTrack, openTestDatabase } from "./testDatabase.ts";

test("missing songs at the places another disc's files have are not looked up", async () => {
  const db = await openTestDatabase();
  for (let trackNumber = 1; trackNumber <= 30; trackNumber++) {
    for (const discNumber of [1, 2]) {
      const title = `Song ${discNumber}.${trackNumber}`;
      const song = { title, album: "Box", artist: "Radiohead", trackNumber, durationMs: 200_000 };
      const id = addTrack(db, song);
      const key = recordingKey({ ...song, albumArtist: "Radiohead", discNumber });
      db.run(
        sql`UPDATE tracks SET disc_number = ${discNumber}, recording_key = ${key} WHERE id = ${id}`,
      );
      if (discNumber === 2)
        db.run(sql`UPDATE tracks SET path = NULL, size_bytes = 0 WHERE id = ${id}`);
    }
  }
  let steps = 0;
  for (const _ of claimAccountSongsSteps(db, creditSplits(), 1)) steps += 1;
  // One step each to read; a song looked up would add its own.
  assert.equal(steps, 2);
});
