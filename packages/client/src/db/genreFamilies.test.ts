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
const song = (
  title: string,
  genre: string,
  beside?: string,
  into = db,
  artist = "Night Ferry",
): number => {
  const id = addTrack(into, { title, artist, genre });
  if (beside !== undefined) decide(id, beside, into);
  return id;
};

const decide = (id: number, beside: string | null, into = db) =>
  keepTaggedTrackDecision(into, id, {
    recording: `r${id}`,
    rules: "1",
    beside: beside === null ? null : { genre: beside, confirmed: false, origin: "wikidata" },
  });

/** The songs each two listed genres share, by their names, which the genres' own songs agree with. */
const shared = (from = db): Record<string, number> => {
  const genres = listGenres(from).map((genre) => ({
    ...genre,
    songs: new Set(selectGenreSongIds(from, genre.id)),
  }));
  const said = new Map(
    genres.flatMap((genre) =>
      (genre.shared ?? []).map((pair) => [`${genre.id} ${pair.genreId}`, pair.trackCount] as const),
    ),
  );
  const pairs: Record<string, number> = {};
  for (const [at, a] of genres.entries()) {
    assert.equal(a.trackCount, a.songs.size, a.name);
    for (const b of genres.slice(at + 1)) {
      const count = said.get(`${Math.min(a.id, b.id)} ${Math.max(a.id, b.id)}`) ?? 0;
      assert.equal(count, a.songs.intersection(b.songs).size, `${a.name} and ${b.name}`);
      if (count > 0) pairs[`${a.name} + ${b.name}`] = count;
    }
  }
  assert.equal(said.size, Object.keys(pairs).length, "a pair names a genre that isn't listed");
  return pairs;
};

/** Each genre's count. */
const counts = (from = db): Record<string, number> =>
  Object.fromEntries(listGenres(from).map((genre) => [genre.name, genre.trackCount]));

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

describe("a song that Brazilian funk moves (#2855) is counted where it goes", () => {
  const amber = (into = db) => song("Amber", "Funk", "Soul", into, "MC Faísca");
  const apart = { "Funk Carioca": 1, Soul: 1, "Brazilian Funk": 1 };

  const assertUnexplained = () => {
    assert.deepEqual(shared(), { "Funk + Soul": 1 });
    assert.deepEqual(families(), { "R&B": 1 });
  };
  const assertMoved = (from = db) => {
    assert.deepEqual(counts(from), apart);
    assert.deepEqual(shared(from), { "Brazilian Funk + Soul": 1 });
    assert.deepEqual(families(from), { "Brazilian Funk": 2, "R&B": 1 });
  };

  test("by another song of its artist, there and back", () => {
    amber();
    assertUnexplained();
    const dune = song("Dune", "Funk Carioca", undefined, db, "MC Faísca");
    assertMoved();
    db.run(sql`UPDATE tracks SET genre_id = NULL WHERE id = ${dune}`);
    assertUnexplained();
    decide(dune, "Funk Carioca");
    assertMoved();
    decide(dune, null);
    assertUnexplained();
    decide(dune, "Funk Carioca");
    deleteTracksById(db, [dune]);
    assertUnexplained();
  });

  test("by the genre beside it, there and back", () => {
    const id = amber();
    song("Bridge", "Soul & Funk", "Soul");
    assert.deepEqual(families(), { "R&B": 2, "Soul & Funk": 1 });
    decide(id, "Funk Carioca");
    assert.deepEqual(counts(), { "Funk Carioca": 1, Soul: 1, "Soul & Funk": 1 });
    assert.deepEqual(shared(), { "Soul + Soul & Funk": 1 });
    assert.deepEqual(families(), { "Brazilian Funk": 1, "R&B": 1, "Soul & Funk": 1 });
    decide(id, "Soul");
    assert.deepEqual(shared(), { "Funk + Soul": 1, "Soul + Soul & Funk": 1 });
    assert.deepEqual(families(), { "R&B": 2, "Soul & Funk": 1 });
  });

  test("once in Brazilian Funk when two of its names are", () => {
    song("Amber", "Funk Carioca", "Baile Funk", db, "MC Faísca");
    song("Bridge", "Soul & Funk", undefined, db, "MC Faísca");
    assert.deepEqual(shared(), { "Baile Funk + Funk Carioca": 1 });
    assert.deepEqual(families(), { "Brazilian Funk": 2 });
  });

  for (const through of ["0109_probable_genre_order", "0110_brazilian_funk_apart"])
    test(`in a Library updated from ${through}, and as it changes after`, async () => {
      db = await openTestDatabase({ through });
      amber();
      const dune = song("Dune", "Funk Carioca", undefined, db, "MC Faísca");
      await migrateTestDatabase(db);
      assertMoved();
      deleteTracksById(db, [dune]);
      assertUnexplained();
      song("Dune", "Funk Carioca", undefined, db, "MC Faísca");
      assertMoved();
    });
});

test("the songs two genres share are said by one of them alone", () => {
  song("Amber", "Rock");
  song("Bridge", "Rock", "Grunge");
  const idOf = (name: string) => listGenres(db).find((genre) => genre.name === name)!.id;
  const said = listGenres(db).flatMap((genre) => genre.shared ?? []);
  assert.deepEqual(said, [{ genreId: Math.max(idOf("Rock"), idOf("Grunge")), trackCount: 1 }]);
});

test("a Library that already has songs in two genres is counted by the update", async () => {
  const old = await openTestDatabase({ through: "0109_probable_genre_order" });
  song("Amber", "Rock", undefined, old);
  song("Bridge", "Rock", "Grunge", old);
  song("Canal", "Rock", "Grunge", old);
  await migrateTestDatabase(old);
  assert.deepEqual(families(old), { Rock: 3 });
});
