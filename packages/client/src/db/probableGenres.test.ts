/// <reference types="node" />
/** #2813: a genre lists the songs that have it beside their own, the probable ones marked. */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { GenreDecision, PreciseGenre } from "@wave/core";
import { sql } from "drizzle-orm";
import { libraryCounts } from "./counts.ts";
import { creditSplits } from "./credits.ts";
import {
  keepGenreClassification,
  keepTaggedTrackDecision,
  trackGenreCopy,
} from "./genreClassifications.ts";
import { selectGenreFindTexts, selectGenreOpening, selectGenreOrderSlice } from "./genrePages.ts";
import { selectGenreSongIds } from "./genres.ts";
import { getGenreSync, listGenres } from "./libraryQueries.ts";
import { pruneOrphans } from "./save.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";
import { deleteTracksById, selectLibraryHealthSongs } from "./tracks.ts";

const TITLE = { key: "title", descending: false } as const;

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

const genreId = (name: string): number | undefined =>
  listGenres(db).find((genre) => genre.name === name)?.id;

const beside = (genre: string, confirmed = false): PreciseGenre => ({
  genre,
  confirmed,
  origin: "wikidata",
});

/** Decides [genre] beside the tag of [id]. */
const decide = (id: number, genre: PreciseGenre | null) =>
  keepTaggedTrackDecision(db, id, { recording: `r${id}`, rules: "1", beside: genre });

/** What the genre's page lists, a probable song with a "?"; null when there is no such page. */
const page = (name: string): string[] | null => {
  const id = genreId(name);
  if (id === undefined) return null;
  const opening = selectGenreOpening(db, id, TITLE)!;
  const titles = opening.songs.map(
    (song) => `${song.title}${opening.order.probable.includes(song.id) ? "?" : ""}`,
  );
  // Everything that reads the genre agrees with the rows its page shows.
  assert.equal(opening.genre.trackCount, titles.length);
  assert.equal(listGenres(db).find((genre) => genre.id === id)!.trackCount, titles.length);
  const ids = opening.songs.map((song) => song.id);
  assert.deepEqual(
    getGenreSync(db, id)!.songs.map((song) => song.id),
    ids,
  );
  const inIdOrder = [...ids].sort((a, b) => a - b);
  assert.deepEqual(
    selectGenreSongIds(db, id).sort((a, b) => a - b),
    inIdOrder,
  );
  assert.deepEqual(
    selectGenreFindTexts(db, id, null).texts.map(([song]) => song),
    inIdOrder,
  );
  return titles;
};

const revisions = () =>
  Object.fromEntries(
    db
      .all<{ name: string; revision: number }>(
        sql`SELECT g.name, r.revision FROM genre_order_revisions r JOIN genres g ON g.id = r.genre_id`,
      )
      .map((row) => [row.name, row.revision]),
  );

describe("a song with a genre beside its own", () => {
  test("is in both genres, marked only in the probable one, whose page comes with it", () => {
    addTrack(db, { title: "Amber", artist: "Night Ferry", genre: "Rock" });
    const song = addTrack(db, { title: "Bridge", artist: "Night Ferry", genre: "Rock" });
    assert.equal(libraryCounts(db).genres, 1);
    decide(song, beside("Nu Metal"));
    assert.deepEqual(page("Rock"), ["Amber", "Bridge"]);
    assert.deepEqual(page("Nu Metal"), ["Bridge?"]);
    assert.equal(libraryCounts(db).genres, 2);
  });

  test("isn't marked once the genre is confirmed, and leaves it for another", () => {
    const song = addTrack(db, { title: "Bridge", artist: "Night Ferry", genre: "Rock" });
    decide(song, beside("Nu Metal"));
    decide(song, beside("Nu Metal", true));
    assert.deepEqual(page("Nu Metal"), ["Bridge"]);
    decide(song, beside("Grunge"));
    assert.equal(page("Nu Metal"), null);
    assert.deepEqual(page("Grunge"), ["Bridge?"]);
    decide(song, null);
    assert.equal(page("Grunge"), null);
    assert.deepEqual(page("Rock"), ["Bridge"]);
    assert.deepEqual(db.all(sql`SELECT name FROM genres`), [{ name: "Rock" }]);
  });

  test("without a genre of its own is in the probable one alone, and isn't without a genre", () => {
    const song = addTrack(db, { title: "Canal", artist: "Os Faróis" });
    const none: GenreDecision = {
      outcome: "unknown",
      reason: "noEvidence",
      genres: [],
      evidence: [],
      local: false,
    };
    keepGenreClassification(db, "r", [trackGenreCopy(song)], none, "1", 1, beside("Shoegaze"));
    assert.deepEqual(page("Shoegaze"), ["Canal?"]);
    const [read] = selectLibraryHealthSongs(db);
    assert.deepEqual([read!.genre, read!.besideGenre], [null, "Shoegaze"]);
  });

  test("leaves the genre with a new tag, and is back with the tag it was decided with", () => {
    const song = addTrack(db, { title: "Bridge", artist: "Night Ferry", genre: "Rock" });
    addTrack(db, { title: "Tide", artist: "Night Ferry", genre: "Jazz" });
    addTrack(db, { title: "Undertow", artist: "Night Ferry", genre: "Rock" });
    const tag = (genre: string, genres: string | null = null) =>
      db.run(sql`UPDATE tracks SET genre_id = (SELECT id FROM genres WHERE name = ${genre}),
        genres = ${genres} WHERE id = ${song}`);
    decide(song, beside("Nu Metal"));
    tag("Jazz");
    assert.equal(page("Nu Metal"), null);
    assert.deepEqual(page("Jazz"), ["Bridge", "Tide"]);
    assert.equal(selectLibraryHealthSongs(db, [song])[0]!.besideGenre, null);
    // A scan in between takes only the genres nothing names.
    pruneOrphans(db, creditSplits());
    tag("Rock", '["Rock","Live"]');
    assert.equal(page("Nu Metal"), null, "another value of its tag is another tag");
    tag("Rock");
    assert.deepEqual(page("Nu Metal"), ["Bridge?"]);
    db.run(sql`UPDATE genres SET name = 'ROCK' WHERE name = 'Rock'`);
    assert.equal(page("Nu Metal"), null, "its genre was written another way");
    db.run(sql`UPDATE genres SET name = 'Rock' WHERE name = 'ROCK'`);
    assert.deepEqual(page("Nu Metal"), ["Bridge?"]);
  });

  test("is listed once when its own genre becomes the one beside it", () => {
    const song = addTrack(db, { title: "Bridge", artist: "Night Ferry", genre: "Rock" });
    decide(song, beside("Nu Metal"));
    db.run(sql`UPDATE tracks SET genre_id = (SELECT id FROM genres WHERE name = 'Nu Metal')
      WHERE id = ${song}`);
    assert.deepEqual(page("Nu Metal"), ["Bridge"]);
  });

  test("takes its genre along when it is deleted", () => {
    const song = addTrack(db, { title: "Bridge", artist: "Night Ferry", genre: "Rock" });
    decide(song, beside("Nu Metal"));
    deleteTracksById(db, [song]);
    assert.deepEqual(listGenres(db), []);
    assert.deepEqual(db.all(sql`SELECT * FROM genre_order`), []);
  });
});

describe("a page being read", () => {
  test("starts again when a decision changes its genre, and goes on when one changes another", () => {
    const songs = ["Amber", "Bridge", "Canal"].map((title) =>
      addTrack(db, { title, artist: "Night Ferry", genre: "Rock" }),
    );
    decide(songs[0]!, beside("Nu Metal"));
    decide(songs[1]!, beside("Nu Metal"));
    const before = revisions();
    // Decided again, the same.
    decide(songs[0]!, beside("Nu Metal"));
    assert.deepEqual(revisions(), before);
    const metal = genreId("Nu Metal")!;
    const cursor = selectGenreOrderSlice(db, metal, TITLE, null, 1)!.next!;
    decide(songs[2]!, beside("Nu Metal"));
    assert.equal(revisions()["Rock"], before["Rock"]);
    assert.equal(selectGenreOrderSlice(db, metal, TITLE, cursor, 1), null);
  });
});
