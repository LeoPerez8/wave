/// <reference types="node" />
/**
 * Genre hints (spec #2100, ticket #2109): Home's mix songs carry a provisional classification's
 * genres as hints for Magic Queue and the Genre mixes, and nothing else reads them.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { decideGenre, genreClassificationVersion, genreRecordingKey } from "@wave/core";
import {
  keepGenreClassification,
  streamGenreHints,
  trackGenreCopy,
  videoGenreCopy,
} from "./genreClassifications.ts";
import { keepStreamedGenre, streamGenres, streamedSongGenres } from "./streamedGenres.ts";
import { mixSongs, mixSongsInOrder, mixSongsPage } from "./mixInputs.ts";
import { selectSongGenres } from "./tracks.ts";
import { addTrack, openTestDatabase } from "./testDatabase.ts";

const VERSION = genreClassificationVersion();

const albumClaim = (genres: readonly string[]) =>
  decideGenre({
    claims: [
      {
        source: "deezer",
        origin: "deezer-album",
        version: "1",
        rights: "terms",
        scope: "albumEdition",
        edition: "deezer:1",
        genres,
      },
    ],
  });

const storeClaim = (genres: readonly string[]) =>
  decideGenre({
    claims: [
      {
        source: "store",
        origin: "store",
        version: "1",
        rights: "terms",
        scope: "recording",
        reliable: true,
        genres,
      },
    ],
  });

test("a provisional classification reaches the mix songs as hints, a confirmed one as the genre", async () => {
  const db = await openTestDatabase();
  const hinted = addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
  const confirmed = addTrack(db, { title: "Day Ride", artist: "Aurora Lane" });
  const plain = addTrack(db, { title: "Dusk", artist: "Aurora Lane" });
  const keyOf = (title: string) =>
    genreRecordingKey({ title, credit: "Aurora Lane", album: null, durationMs: 180_000 })!;
  keepGenreClassification(
    db,
    keyOf("Night Drive"),
    [trackGenreCopy(hinted)],
    albumClaim(["Pop"]),
    VERSION,
    1,
  );
  keepGenreClassification(
    db,
    keyOf("Day Ride"),
    [trackGenreCopy(confirmed)],
    storeClaim(["Grunge"]),
    VERSION,
    1,
  );
  const of = (songs: readonly { id: number; genre?: string | null; genreHints?: unknown }[]) =>
    Object.fromEntries(
      songs.map((song) => [song.id, { genre: song.genre ?? null, hints: song.genreHints ?? null }]),
    );
  const wanted = {
    [hinted]: { genre: null, hints: ["Pop"] },
    [confirmed]: { genre: "Grunge", hints: null },
    [plain]: { genre: null, hints: null },
  };
  assert.deepEqual(of(mixSongs(db)), wanted);
  assert.deepEqual(of(mixSongsInOrder(db)), wanted);
  assert.deepEqual(of(mixSongsPage(db, hinted - 1, {}, 1)), { [hinted]: wanted[hinted] });
  // The Library's genre values never take a hint.
  assert.deepEqual(selectSongGenres(db), []);
});

test("a stream's hints are read for the Genre mixes, and Stats never reads them", async () => {
  const db = await openTestDatabase();
  keepGenreClassification(
    db,
    "recording-1",
    [videoGenreCopy("v1")],
    albumClaim(["Rock"]),
    VERSION,
    1,
  );
  keepGenreClassification(
    db,
    "recording-2",
    [videoGenreCopy("v2")],
    storeClaim(["Jazz"]),
    VERSION,
    1,
  );
  assert.deepEqual([...streamGenreHints(db, ["v1", "v2", "v3"])], [["v1", ["Rock"]]]);
  assert.deepEqual(
    streamedSongGenres(db, ["v1", "v2"]).map((row) => row.id),
    ["v2"],
  );
});

test("Magic Queue reads a stream's own genres, else its hints", async () => {
  const db = await openTestDatabase();
  keepGenreClassification(
    db,
    "recording-1",
    [videoGenreCopy("v1")],
    albumClaim(["Rock"]),
    VERSION,
    1,
  );
  keepGenreClassification(
    db,
    "recording-2",
    [videoGenreCopy("v2")],
    storeClaim(["Jazz"]),
    VERSION,
    1,
  );
  // A phone's older Deezer answer is the stream's own genre, and outranks a hint.
  keepGenreClassification(
    db,
    "recording-3",
    [videoGenreCopy("v3")],
    albumClaim(["Pop"]),
    VERSION,
    1,
  );
  keepStreamedGenre(db, "v3", "Metal");
  keepStreamedGenre(db, "v4", null);
  assert.deepEqual(Object.fromEntries(streamGenres(db, ["v1", "v2", "v3", "v4", "v5"])), {
    v1: { genres: null, genreHints: ["Rock"] },
    v2: { genres: ["Jazz"], genreHints: null },
    v3: { genres: ["Metal"], genreHints: null },
  });
  assert.equal(streamGenres(db, []).size, 0);
});
