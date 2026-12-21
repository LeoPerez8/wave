/**
 * #2479: a Track keeps what kind of video it was downloaded from (`tracks.video_type`), and an
 * update infers it once for the music videos downloaded before.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeTrack } from "@wave/core";
import { eq, sql } from "drizzle-orm";

import type { IndexedTrack } from "../types.ts";
import { creditSplits } from "./credits.ts";
import { saveBatch } from "./save.ts";
import * as schema from "./schema.ts";
import {
  addTrack,
  migrateTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "./testDatabase.ts";

const file = (title: string, extra: Partial<IndexedTrack> = {}): IndexedTrack => ({
  ...normalizeTrack({
    path: `/Music/${title}.m4a`,
    title,
    artist: "Bad Omens",
    album: "The Death of Peace of Mind",
    durationMs: 250_000,
  }),
  sizeBytes: 1_000,
  modifiedAt: 0,
  sampleRate: null,
  bitrateKbps: null,
  artworkHash: null,
  hasLyrics: false,
  explicit: "unknown",
  ...extra,
});

const save = (db: TestDatabase, track: IndexedTrack): void => {
  saveBatch(db, creditSplits(), [track], [], [], 1);
};

const kindAt = (db: TestDatabase, path: string) =>
  db
    .select({ videoId: schema.tracks.videoId, videoType: schema.tracks.videoType })
    .from(schema.tracks)
    .where(eq(schema.tracks.path, path))
    .get();

test("a download keeps the kind of video it came from", async () => {
  const db = await openTestDatabase();
  save(db, file("Like A Villain", { videoId: "omv", videoType: "omv" }));
  assert.deepEqual(kindAt(db, "/Music/Like A Villain.m4a"), { videoId: "omv", videoType: "omv" });
});

test("a scan saving the file again without a video keeps its video and kind", async () => {
  const db = await openTestDatabase();
  save(db, file("Like A Villain", { videoId: "omv", videoType: "omv" }));
  save(db, file("Like A Villain"));
  assert.deepEqual(kindAt(db, "/Music/Like A Villain.m4a"), { videoId: "omv", videoType: "omv" });
});

test("another download over the file brings its own video and kind", async () => {
  const db = await openTestDatabase();
  save(db, file("Like A Villain", { videoId: "omv", videoType: "omv" }));
  save(db, file("Like A Villain", { videoId: "atv", videoType: "song" }));
  assert.deepEqual(kindAt(db, "/Music/Like A Villain.m4a"), { videoId: "atv", videoType: "song" });
  // A video YouTube said nothing of leaves no kind behind from the one before.
  save(db, file("Like A Villain", { videoId: "other" }));
  assert.deepEqual(kindAt(db, "/Music/Like A Villain.m4a"), { videoId: "other", videoType: null });
});

test("a file without a video has no kind", async () => {
  const db = await openTestDatabase();
  save(db, file("Just Pretend", { videoType: "omv" }));
  assert.deepEqual(kindAt(db, "/Music/Just Pretend.m4a"), { videoId: null, videoType: null });
});

test("the update infers a video for a file with a video id that came without an album", async () => {
  const db = await openTestDatabase({ through: "0091_retire_quality_switch" });
  const video = addTrack(db, { title: "Video", album: "Unknown Album" });
  const notFound = addTrack(db, { title: "Deezer said no", album: "Unknown Album" });
  const onAlbum = addTrack(db, { title: "On its album", album: "Concrete Jungle" });
  const noVideo = addTrack(db, { title: "No video", album: "Unknown Album" });
  db.run(
    sql`UPDATE tracks SET video_id = 'v' || id WHERE id IN (${video}, ${notFound}, ${onAlbum})`,
  );
  db.run(sql`UPDATE tracks SET video_album_lookup = 'notFound' WHERE id = ${notFound}`);

  await migrateTestDatabase(db);

  const kinds = new Map(
    db
      .select({ id: schema.tracks.id, videoType: schema.tracks.videoType })
      .from(schema.tracks)
      .all()
      .map(({ id, videoType }) => [id, videoType]),
  );
  assert.deepEqual(
    [video, notFound, onAlbum, noVideo].map((id) => kinds.get(id)),
    ["video", null, null, null],
  );
});
