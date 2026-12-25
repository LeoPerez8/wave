/// <reference types="node" />
/** #2855: Brazilian funk under a store's ambiguous name is listed as Brazilian funk alone. */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { normalizeTrack } from "@wave/core";
import { sql } from "drizzle-orm";
import { libraryCounts } from "./counts.ts";
import { creditSplits } from "./credits.ts";
import { keepTaggedTrackDecision } from "./genreClassifications.ts";
import { selectGenreFindTexts, selectGenreOpening, selectGenreOrderSlice } from "./genrePages.ts";
import { selectGenreSongIds } from "./genres.ts";
import { getGenreSync, listGenres } from "./libraryQueries.ts";
import { pruneOrphans, saveBatch } from "./save.ts";
import {
  addTrack,
  migrateTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "./testDatabase.ts";
import { deleteTracksById } from "./tracks.ts";

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

interface TestSong {
  readonly title: string;
  readonly artist: string;
  readonly genre?: string | null;
  /** Every value of the tag, when it has several. */
  readonly genres?: readonly string[];
}

/** Saves a file as a scan does, again when it is there; its Track id. */
const save = ({ title, artist, genre = null, genres }: TestSong): number =>
  saveBatch(
    db,
    creditSplits(),
    [
      {
        ...normalizeTrack({
          path: `/Music/${title}.mp3`,
          title,
          artist,
          album: "Baía",
          durationMs: 1000,
          genre: genres?.[0] ?? genre,
          genres,
        }),
        sizeBytes: 1,
        modifiedAt: 0,
        sampleRate: null,
        bitrateKbps: null,
        artworkHash: null,
        hasLyrics: false,
        explicit: "unknown" as const,
        videoId: null,
      },
    ],
    [],
    [],
    0,
  ).trackIds[0]!;

const beside = (id: number, genre: string | null) =>
  keepTaggedTrackDecision(db, id, {
    recording: `r${id}`,
    rules: "1",
    beside: genre === null ? null : { genre, confirmed: false, origin: "wikidata" },
  });

const SORTS = (["title", "artist", "album", "added"] as const).flatMap((key) => [
  { key, descending: false },
  { key, descending: true },
]);

/** Each listed genre with its songs' titles, checked to be the same wherever the genre is read. */
const listing = (): Record<string, string[]> => {
  const genres = listGenres(db);
  assert.equal(libraryCounts(db).genres, genres.length);
  return Object.fromEntries(
    genres.map(({ id, name, trackCount }) => {
      const songs = getGenreSync(db, id)!.songs;
      const ids = songs.map((song) => song.id).sort((a, b) => a - b);
      assert.equal(trackCount, ids.length);
      const inIdOrder = (read: readonly number[]) => [...read].sort((a, b) => a - b);
      assert.deepEqual(inIdOrder(selectGenreSongIds(db, id)), ids);
      assert.deepEqual(
        selectGenreFindTexts(db, id, null).texts.map(([song]) => song),
        ids,
      );
      for (const sort of SORTS) {
        const opening = selectGenreOpening(db, id, sort)!;
        assert.equal(opening.genre.trackCount, ids.length);
        assert.deepEqual(inIdOrder(opening.songs.map((song) => song.id)), ids);
        assert.deepEqual(inIdOrder(selectGenreOrderSlice(db, id, sort, null)!.ids), ids);
      }
      return [name, songs.map((song) => song.title)];
    }),
  );
};

describe("a song tagged with a name stores give either funk", () => {
  test("is under the Brazilian funk beside it alone, and the emptied name isn't listed", () => {
    const song = save({ title: "Amber", artist: "MC Faísca", genre: "Soul & Funk" });
    assert.deepEqual(listing(), { "Soul & Funk": ["Amber"] });
    beside(song, "Funk Carioca");
    assert.deepEqual(listing(), { "Funk Carioca": ["Amber"] });
    beside(song, null);
    assert.deepEqual(listing(), { "Soul & Funk": ["Amber"] });
  });

  test("is under Brazilian Funk when the tag's other value says so", () => {
    save({ title: "Amber", artist: "MC Faísca", genres: ["Soul & Funk", "Baile Funk"] });
    assert.deepEqual(listing(), { "Brazilian Funk": ["Amber"] });
    pruneOrphans(db, creditSplits());
    assert.deepEqual(listing(), { "Brazilian Funk": ["Amber"] });
  });

  test("is under Brazilian Funk when another song of its artist is Brazilian funk", () => {
    save({ title: "Amber", artist: "MC Faísca", genre: "Soul & Funk" });
    save({ title: "Bridge", artist: "MC Faísca", genre: "Funk" });
    save({ title: "Canal", artist: "Night Ferry", genre: "Soul & Funk" });
    assert.deepEqual(listing(), { Funk: ["Bridge"], "Soul & Funk": ["Amber", "Canal"] });
    save({ title: "Dune", artist: "MC Faísca", genre: "Funk Carioca" });
    const apart = {
      "Brazilian Funk": ["Amber", "Bridge"],
      "Funk Carioca": ["Dune"],
      "Soul & Funk": ["Canal"],
    };
    assert.deepEqual(listing(), apart);
    pruneOrphans(db, creditSplits());
    assert.deepEqual(listing(), apart);
  });

  test("is under Brazilian Funk whichever way the store joins soul and funk", () => {
    save({ title: "Amber", artist: "MC Faísca", genre: "Funk / Soul" });
    save({ title: "Bridge", artist: "Night Ferry", genre: "Funk / Soul" });
    save({ title: "Dune", artist: "MC Faísca", genre: "Funk Carioca" });
    assert.deepEqual(listing(), {
      "Brazilian Funk": ["Amber"],
      "Funk / Soul": ["Bridge"],
      "Funk Carioca": ["Dune"],
    });
  });

  test("keeps another genre beside it when its artist says Brazilian funk", () => {
    const song = save({ title: "Amber", artist: "MC Faísca", genre: "Funk" });
    save({ title: "Dune", artist: "MC Faísca", genre: "Funk Carioca" });
    beside(song, "Trap");
    assert.deepEqual(listing(), {
      "Brazilian Funk": ["Amber"],
      "Funk Carioca": ["Dune"],
      Trap: ["Amber"],
    });
  });

  test("is under one genre when the name beside it is ambiguous too", () => {
    const song = save({ title: "Amber", artist: "MC Faísca", genre: "Soul & Funk" });
    const rap = save({ title: "Bridge", artist: "MC Faísca", genre: "Rap" });
    beside(song, "Funk");
    beside(rap, "Funk");
    assert.deepEqual(listing(), {
      Funk: ["Amber", "Bridge"],
      Rap: ["Bridge"],
      "Soul & Funk": ["Amber"],
    });
    beside(save({ title: "Dune", artist: "MC Faísca", genre: "Funk Carioca" }), "Funk");
    assert.deepEqual(listing(), {
      "Brazilian Funk": ["Amber", "Bridge"],
      "Funk Carioca": ["Dune"],
      Rap: ["Bridge"],
    });
  });

  test("stays where it is by an artist without Brazilian funk, and so does Soul by any", () => {
    save({ title: "Amber", artist: "Night Ferry", genre: "Funk" });
    save({ title: "Bridge", artist: "Night Ferry", genre: "Soul" });
    save({ title: "Canal", artist: "MC Faísca", genre: "Soul" });
    save({ title: "Dune", artist: "MC Faísca", genre: "Funk Carioca" });
    assert.deepEqual(listing(), {
      Funk: ["Amber"],
      "Funk Carioca": ["Dune"],
      Soul: ["Bridge", "Canal"],
    });
  });

  test("shares nothing with the songs of no known artist", () => {
    save({ title: "Amber", artist: "", genre: "Funk" });
    save({ title: "Dune", artist: "", genre: "Funk Carioca" });
    assert.deepEqual(listing(), { Funk: ["Amber"], "Funk Carioca": ["Dune"] });
  });
});

describe("a song's place follows", () => {
  const known = { "Brazilian Funk": ["Amber"], "Funk Carioca": ["Dune"] };
  let dune: number;
  beforeEach(() => {
    save({ title: "Amber", artist: "MC Faísca", genre: "Soul & Funk" });
    dune = save({ title: "Dune", artist: "MC Faísca", genre: "Funk Carioca" });
    assert.deepEqual(listing(), known);
  });

  test("the tag of the artist's other song", () => {
    save({ title: "Dune", artist: "MC Faísca", genre: "Rock" });
    assert.deepEqual(listing(), { Rock: ["Dune"], "Soul & Funk": ["Amber"] });
    save({ title: "Dune", artist: "MC Faísca", genre: "Funk Carioca" });
    assert.deepEqual(listing(), known);
  });

  test("the genre beside the artist's other song, while that song has the tag it was decided with", () => {
    save({ title: "Dune", artist: "MC Faísca", genre: "Pop" });
    beside(dune, "Baile Funk");
    assert.deepEqual(listing(), {
      "Baile Funk": ["Dune"],
      "Brazilian Funk": ["Amber"],
      Pop: ["Dune"],
    });
    save({ title: "Dune", artist: "MC Faísca", genre: "Rock" });
    assert.deepEqual(listing(), { Rock: ["Dune"], "Soul & Funk": ["Amber"] });
  });

  test("the artist's last such song leaving, not one of several", () => {
    const more = save({ title: "Ember", artist: "MC Faísca", genre: "Funk Carioca" });
    deleteTracksById(db, [dune]);
    assert.deepEqual(listing(), { "Brazilian Funk": ["Amber"], "Funk Carioca": ["Ember"] });
    deleteTracksById(db, [more]);
    assert.deepEqual(listing(), { "Soul & Funk": ["Amber"] });
  });

  test("the artists credited, on either song", () => {
    save({ title: "Dune", artist: "Night Ferry", genre: "Funk Carioca" });
    assert.deepEqual(listing(), { "Funk Carioca": ["Dune"], "Soul & Funk": ["Amber"] });
    save({ title: "Dune", artist: "Night Ferry feat. MC Faísca", genre: "Funk Carioca" });
    assert.deepEqual(listing(), known);
    save({ title: "Amber", artist: "Outra Voz", genre: "Soul & Funk" });
    assert.deepEqual(listing(), { "Funk Carioca": ["Dune"], "Soul & Funk": ["Amber"] });
  });

  test("its own tag", () => {
    save({ title: "Amber", artist: "MC Faísca", genre: "Soul" });
    assert.deepEqual(listing(), { "Funk Carioca": ["Dune"], Soul: ["Amber"] });
    save({ title: "Amber", artist: "MC Faísca", genre: "Funk" });
    assert.deepEqual(listing(), known);
  });
});

test("songs that are Brazilian funk only through their artist prove nothing about each other", () => {
  const first = save({ title: "Amber", artist: "MC Faísca feat. DJ Maré", genre: "Soul & Funk" });
  save({ title: "Bridge", artist: "DJ Maré", genre: "Soul & Funk" });
  beside(first, "Funk Carioca");
  save({ title: "Canal", artist: "MC Faísca", genre: "Soul & Funk" });
  assert.deepEqual(listing(), {
    "Brazilian Funk": ["Bridge", "Canal"],
    "Funk Carioca": ["Amber"],
  });
  beside(first, null);
  assert.deepEqual(listing(), { "Soul & Funk": ["Amber", "Bridge", "Canal"] });
});

test("one more Brazilian funk song of an artist already known changes no other page", () => {
  save({ title: "Amber", artist: "MC Faísca", genre: "Soul & Funk" });
  save({ title: "Dune", artist: "MC Faísca", genre: "Funk Carioca" });
  const family = listGenres(db).find((genre) => genre.name === "Brazilian Funk")!.id;
  const revision = () => selectGenreOpening(db, family, SORTS[0]!)!.revision;
  const before = revision();
  save({ title: "Ember", artist: "MC Faísca", genre: "Funk Carioca" });
  assert.equal(revision(), before);
});

test("the update corrects a Library that already holds such songs", async () => {
  db = await openTestDatabase({ through: "0109_probable_genre_order" });
  const add = (title: string, artist: string, genre: string) =>
    addTrack(db, { title, artist, genre });
  beside(add("Amber", "MC Faísca", "Soul & Funk"), "Funk Carioca");
  add("Bridge", "MC Faísca", "Funk");
  add("Canal", "Night Ferry", "Soul & Funk");
  add("Dune", "Night Ferry", "Rock");
  beside(add("Ember", "Unknown Artist", "Funk"), "Baile Funk");
  add("Gale", "MC Faísca", "Funk & Soul");
  const values = add("Fjord", "Outra Voz", "Soul & Funk");
  db.run(sql`UPDATE tracks SET genres = '["Soul & Funk","Funk Paulista"]' WHERE id = ${values}`);
  const tags = () =>
    db.all(sql`SELECT t.title, g.name, t.genres FROM tracks t
    JOIN genres g ON g.id = t.genre_id ORDER BY t.id`);
  const tagged = tags();
  await migrateTestDatabase(db);
  assert.deepEqual(listing(), {
    "Baile Funk": ["Ember"],
    "Brazilian Funk": ["Bridge", "Fjord", "Gale"],
    "Funk Carioca": ["Amber"],
    Rock: ["Dune"],
    "Soul & Funk": ["Canal"],
  });
  assert.deepEqual(tags(), tagged);
});
