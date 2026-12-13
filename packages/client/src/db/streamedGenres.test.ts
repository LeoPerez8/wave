import assert from "node:assert/strict";
import { test } from "node:test";
import {
  pendingStreamedGenres,
  keepStreamedGenre,
  streamedSongGenres,
  streamGenres,
} from "./streamedGenres.ts";
import { addTrack, openTestDatabase, reopenTestDatabase } from "./testDatabase.ts";
import { playEvents } from "./schema.ts";
import { selectSongGenres } from "./tracks.ts";
import { decideGenre } from "@wave/core";
import { keepGenreClassification, trackGenreCopy, videoGenreCopy } from "./genreClassifications.ts";

test("history fill visits each video once, persisting genres and misses across reads", async () => {
  let db = await openTestDatabase();
  for (const [i, videoId] of ["a", "a", "b"].entries()) {
    db.insert(playEvents)
      .values({
        counted: true,
        videoId,
        startedAt: i + 1,
        listenedMs: 20_000,
        durationMs: 60_000,
        endReason: "completed",
      })
      .run();
  }
  assert.deepEqual(pendingStreamedGenres(db, "", 10), ["a", "b"]);
  keepStreamedGenre(db, "a", "Rock");
  keepStreamedGenre(db, "b", null);
  db = await reopenTestDatabase(db);
  assert.deepEqual(pendingStreamedGenres(db, "", 10), []);
  assert.deepEqual(streamedSongGenres(db, ["a", "b", "unknown"]), [
    { id: "a", genre: "Rock" },
    { id: "b", genre: null },
  ]);
});

test("historical streamed snapshots retain the recorded duration for Deezer matching", async () => {
  const { streamedSongsOf } = await import("./streamedSongs.ts");
  const db = await openTestDatabase();
  db.insert(playEvents)
    .values({
      videoId: "old",
      counted: true,
      startedAt: 1,
      listenedMs: 20_000,
      durationMs: 180_000,
      endReason: "completed",
      snapshot: {
        title: "Airbag",
        artist: "Radiohead",
        album: "OK Computer",
        artworkPath: null,
        thumbPath: null,
      },
    })
    .run();
  assert.equal(streamedSongsOf(db, ["old"]).get("old")?.durationMs, 180_000);
});

test("skipped-only streams are never sent for lookup; a later counted play makes them eligible", async () => {
  const db = await openTestDatabase();
  const play = {
    videoId: "skip",
    startedAt: 1,
    listenedMs: 1000,
    durationMs: 60000,
    endReason: "skipped" as const,
  };
  db.insert(playEvents)
    .values({ ...play, counted: false })
    .run();
  assert.deepEqual(pendingStreamedGenres(db, ""), []);
  db.insert(playEvents)
    .values({ ...play, startedAt: 2, counted: true })
    .run();
  assert.deepEqual(pendingStreamedGenres(db, ""), ["skip"]);
});

test("a confirmed genre classification takes precedence over the older Deezer answer", async () => {
  const db = await openTestDatabase();
  keepStreamedGenre(db, "v1", "Rock");
  keepGenreClassification(
    db,
    "recording-1",
    [videoGenreCopy("v1")],
    decideGenre({
      claims: [
        {
          source: "store",
          origin: "store",
          version: "1",
          rights: "terms",
          scope: "recording",
          reliable: true,
          genres: ["Jazz"],
        },
      ],
    }),
    "rules",
    1,
  );
  assert.deepEqual(streamedSongGenres(db, ["v1"]), [{ id: "v1", genre: "Jazz", genres: null }]);
});

for (const streamFirst of [true, false])
  test(
    "shared recording retains styles when " +
      (streamFirst ? "stream" : "download") +
      " arrives first",
    async () => {
      const db = await openTestDatabase();
      const trackId = addTrack(db, { title: "Two Rooms", artist: "A Band", album: "Rooms" });
      const decision = decideGenre({
        claims: [
          {
            source: "catalog",
            origin: "catalog",
            version: "1",
            rights: "terms",
            scope: "recording",
            reliable: true,
            genres: ["House", "Pagode"],
          },
        ],
      });
      const copies = [trackGenreCopy(trackId), videoGenreCopy("v-shared")];
      if (streamFirst) copies.reverse();
      for (const copy of copies)
        keepGenreClassification(db, "recording-shared", [copy], decision, "rules", 1);
      assert.deepEqual(selectSongGenres(db).find((row) => row.id === trackId)?.genres, [
        "House",
        "Pagode",
      ]);

      assert.deepEqual(streamedSongGenres(db, ["v-shared"]), [
        { id: "v-shared", genre: "House", genres: ["House", "Pagode"] },
      ]);
      assert.deepEqual(streamGenres(db, ["v-shared"]).get("v-shared")?.genres, ["House", "Pagode"]);
    },
  );
