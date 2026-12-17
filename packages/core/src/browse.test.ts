import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  GENRE_BAR_FLOOR,
  alphabetIndex,
  artistAlbums,
  genreBarShare,
  indexLetter,
  largestGenre,
  sortKey,
} from "./index.ts";

describe("indexLetter", () => {
  test("files a name under the first letter of its sort key, ignoring articles and accents", () => {
    assert.equal(indexLetter(sortKey("The Beatles")), "B");
    assert.equal(indexLetter(sortKey("Émilie Simon")), "E");
    assert.equal(indexLetter(sortKey("a-ha")), "A");
  });

  test("files names starting with digits, symbols or non-Latin letters under #", () => {
    assert.equal(indexLetter(sortKey("50 Cent")), "#");
    assert.equal(indexLetter(sortKey("!!!")), "#");
    assert.equal(indexLetter(sortKey("Кино")), "#");
    assert.equal(indexLetter(""), "#");
  });
});

describe("alphabetIndex", () => {
  test("lists each letter present once, with the first row filed under it", () => {
    const artists = ["ABBA", "Air", "The Beatles", "Björk", "Coldplay", "Daft Punk", "2Pac"];
    assert.deepEqual(alphabetIndex(artists.map(sortKey)), [
      { letter: "A", index: 0 },
      { letter: "B", index: 2 },
      { letter: "C", index: 4 },
      { letter: "D", index: 5 },
      { letter: "#", index: 6 },
    ]);
  });

  test("an empty list has no letters", () => {
    assert.deepEqual(alphabetIndex([]), []);
  });

  test("a letter seen again later in the list keeps its first row", () => {
    // Non-Latin names sort after the "#" names; they share the # entry.
    assert.deepEqual(alphabetIndex(["abba", "~50 cent", "кино"]), [
      { letter: "A", index: 0 },
      { letter: "#", index: 1 },
    ]);
  });
});

describe("artistAlbums", () => {
  const BJORK = 1;
  const VARIOUS = 2;
  const album = (title: string, albumArtistId: number, year: number | null) => ({
    title,
    titleSort: sortKey(title),
    albumArtistId,
    year,
  });
  const titles = (albums: readonly { title: string }[]) => albums.map((a) => a.title);

  test("albums filed under the artist are theirs; others they play on are Appears On", () => {
    const { albums, appearsOn } = artistAlbums(BJORK, [
      album("Homogenic", BJORK, 1997),
      album("Late Night Tales", VARIOUS, 2002),
      album("Debut", BJORK, 1993),
    ]);
    assert.deepEqual(titles(albums), ["Homogenic", "Debut"]);
    assert.deepEqual(titles(appearsOn), ["Late Night Tales"]);
  });

  test("newest first, undated albums last, then by title ignoring articles", () => {
    const { albums } = artistAlbums(BJORK, [
      album("Vespertine", BJORK, 2001),
      album("The Remixes", BJORK, null),
      album("Biophilia", BJORK, 2011),
      album("Medúlla", BJORK, 2004),
      album("Greatest Hits", BJORK, 2002),
      album("Family Tree", BJORK, 2002),
      album("Anthology", BJORK, null),
    ]);
    assert.deepEqual(titles(albums), [
      "Biophilia",
      "Medúlla",
      "Family Tree",
      "Greatest Hits",
      "Vespertine",
      "Anthology",
      "The Remixes",
    ]);
  });
});

describe("genre bars", () => {
  const genres = [602, 2, 1, 30, 83].map((trackCount) => ({ trackCount }));

  test("the scale is the largest genre's song count", () => {
    assert.equal(largestGenre(genres), 602);
    assert.equal(largestGenre([]), 0);
  });

  test("a bar is the genre's size relative to the largest", () => {
    assert.equal(genreBarShare(602, 602), 1);
    assert.equal(genreBarShare(301, 602), 0.5);
    assert.equal(genreBarShare(83, 602), 83 / 602);
  });

  test("a tiny genre still shows a minimum mark", () => {
    assert.equal(genreBarShare(1, 602), GENRE_BAR_FLOOR);
    assert.ok(GENRE_BAR_FLOOR > 1 / 602);
    assert.ok(GENRE_BAR_FLOOR < 30 / 602);
  });

  test("an empty genre or an empty scale draws nothing, and nothing overflows", () => {
    assert.equal(genreBarShare(0, 602), 0);
    assert.equal(genreBarShare(5, 0), 0);
    assert.equal(genreBarShare(900, 602), 1);
  });

  test("the scale holds while a filter narrows the list", () => {
    const largest = largestGenre(genres);
    const shown = genres.filter((genre) => genre.trackCount < 100);
    assert.equal(genreBarShare(83, largest), 83 / 602);
    assert.notEqual(genreBarShare(83, largestGenre(shown)), genreBarShare(83, largest));
  });
});
