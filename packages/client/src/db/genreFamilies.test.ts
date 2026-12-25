/// <reference types="node" />
/** #2854: a genre family counts and gives each of its songs once, read from the genres' own rows. */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { catalogueOf, genreFamilyList, type BrowseSort } from "@wave/core";
import { sql } from "drizzle-orm";
import { keepTaggedTrackDecision } from "./genreClassifications.ts";
import { selectGenreSongIds, selectGenreSongs } from "./genres.ts";
import { listGenres } from "./libraryQueries.ts";
import {
  addTrack,
  migrateTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "./testDatabase.ts";
import { deleteTracksById } from "./tracks.ts";

const BY_NAME: BrowseSort = { key: "name", descending: false };

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

/** Adds [title] tagged [genre], with [beside] kept beside the tag. */
const song = (title: string, genre: string, beside?: string, into = db): number => {
  const id = addTrack(into, { title, artist: "Night Ferry", genre });
  if (beside !== undefined) decide(id, beside, into);
  return id;
};

const decide = (id: number, beside: string | null, into = db) =>
  keepTaggedTrackDecision(into, id, {
    recording: `r${id}`,
    rules: "1",
    beside: beside === null ? null : { genre: beside, confirmed: false, origin: "wikidata" },
  });

/** Each family's count, which its songs, read as Play reads them, agree with. */
const families = (from = db): Record<string, number> =>
  Object.fromEntries(
    genreFamilyList(listGenres(from), catalogueOf("en"), BY_NAME).families.map((family) => {
      const ids = family.genres.map((genre) => genre.id);
      const songs = selectGenreSongs(from, ...ids).map((row) => row.id);
      assert.equal(songs.length, family.trackCount, `${family.name}'s songs`);
      assert.equal(new Set(songs).size, songs.length, `${family.name} holds a song twice`);
      assert.deepEqual(
        selectGenreSongIds(from, ...ids).sort((a, b) => a - b),
        [...songs].sort((a, b) => a - b),
      );
      return [family.name, family.trackCount];
    }),
  );

describe("a genre family", () => {
  test("counts a song in two of its genres once, and one in two families in each", () => {
    song("Amber", "Rock");
    song("Bridge", "Rock", "Grunge");
    song("Canal", "Rock", "Nu Metal");
    song("Dune", "Metalcore", "Nu Metal");
    assert.deepEqual(families(), { Metal: 2, Rock: 3 });
  });

  test("gives its songs by title, whichever of its genres they are in", () => {
    song("Bridge", "Rock", "Grunge");
    song("Canal", "Rock");
    song("Amber", "Grunge");
    const ids = listGenres(db).map((genre) => genre.id);
    assert.deepEqual(
      selectGenreSongs(db, ...ids).map((row) => row.title),
      ["Amber", "Bridge", "Canal"],
    );
  });

  test("follows a song's tag, the genre beside it and its deletion", () => {
    const bridge = song("Bridge", "Rock", "Grunge");
    const canal = song("Canal", "Rock", "Grunge");
    assert.deepEqual(families(), { Rock: 2 });
    decide(bridge, "Nu Metal");
    assert.deepEqual(families(), { Metal: 1, Rock: 2 });
    decide(bridge, null);
    assert.deepEqual(families(), { Rock: 2 });
    db.run(sql`UPDATE tracks SET title_sort = 'zz' WHERE id = ${canal}`);
    assert.deepEqual(families(), { Rock: 2 });
    db.run(sql`UPDATE tracks SET genre_id = (SELECT id FROM genres WHERE name = 'Grunge')
      WHERE id = ${canal}`);
    assert.deepEqual(families(), { Rock: 2 });
    deleteTracksById(db, [canal]);
    assert.deepEqual(families(), { Rock: 1 });
    deleteTracksById(db, [bridge]);
    assert.deepEqual(families(), {});
  });
});

test("the songs two genres share are said by one of them alone", () => {
  song("Amber", "Rock");
  song("Bridge", "Rock", "Grunge");
  const idOf = (name: string) => listGenres(db).find((genre) => genre.name === name)!.id;
  const shared = listGenres(db).flatMap((genre) => genre.shared ?? []);
  assert.deepEqual(shared, [{ genreId: Math.max(idOf("Rock"), idOf("Grunge")), trackCount: 1 }]);
});

test("a Library that already has songs in two genres is counted by the update", async () => {
  const old = await openTestDatabase({ through: "0109_probable_genre_order" });
  song("Amber", "Rock", undefined, old);
  song("Bridge", "Rock", "Grunge", old);
  song("Canal", "Rock", "Grunge", old);
  await migrateTestDatabase(old);
  assert.deepEqual(families(old), { Rock: 3 });
});
