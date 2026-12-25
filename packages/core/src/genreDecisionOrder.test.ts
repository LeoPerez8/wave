import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPLE_ARTIST_GENRE_SOURCE,
  APPLE_GENRE_SOURCE,
  DEEZER_GENRE_SOURCE,
  GENRE_SOURCES,
  WIKIDATA_GENRE_SOURCE,
  classifyGenre,
  genreClassificationVersion,
  isBroadGenre,
  isSameGenreLabel,
  shownGenresOf,
  withoutGenres,
  type GenreClassificationInput,
  type GenreSourceAnswer,
  type WikidataArtistGenres,
} from "./index.ts";

const recording = { title: "Lush Life", credit: "Zara Larsson", album: "So Good", durationMs: 1 };
const artist = { id: 5, name: "Zara Larsson" };

const deezer = (
  albumGenres: readonly string[] = [],
  version = DEEZER_GENRE_SOURCE.version,
): GenreSourceAnswer => ({
  source: "deezer",
  version,
  checkedAt: 1,
  finding: { albumId: 7, albumGenres, artistAlbumGenres: [], artist },
});
const apple = (...genreNames: string[]): GenreSourceAnswer => ({
  source: "apple",
  version: APPLE_GENRE_SOURCE.version,
  checkedAt: 1,
  finding: { trackIds: [1], genreNames },
});
const appleArtist = (genre: string): GenreSourceAnswer => ({
  source: "apple-artist",
  version: APPLE_ARTIST_GENRE_SOURCE.version,
  checkedAt: 1,
  finding: { artistId: 9, genre, titles: ["Lush Life"] },
});
const wikidata = (finding: Partial<WikidataArtistGenres>): GenreSourceAnswer => ({
  source: "wikidata",
  version: WIKIDATA_GENRE_SOURCE.version,
  checkedAt: 1,
  finding: { known: true, genres: [], songs: [], ...finding },
});
/** Wikidata states [genre] on the song itself. */
const stated = (genre: string) =>
  wikidata({ songs: [{ titles: ["Lush Life"], genres: [genre], performers: 1 }] });

const classify = (input: Partial<GenreClassificationInput>, sources = GENRE_SOURCES) =>
  classifyGenre({ recording, answers: [], ...input }, sources);
const lastFm = (label: string | null, ...others: string[]) => ({ label, others });
const popSongs = Array.from({ length: 12 }, () => "Pop");

describe("one order of sources", () => {
  test("the fitting Last.fm label, then the song on Wikidata, then Apple: the first wins", () => {
    const answers = [apple("Reggae"), stated("jazz"), deezer(["Metal"])];
    assert.deepEqual(
      shownGenresOf(classify({ answers, lastFm: lastFm("Techno", "Techno", "Techno") }).decision),
      ["Techno"],
    );
    assert.deepEqual(shownGenresOf(classify({ answers }).decision), ["Jazz"]);
    assert.deepEqual(shownGenresOf(classify({ answers: [answers[0]!, answers[2]!] }).decision), [
      "Reggae",
    ]);
  });

  test("a Last.fm label the artist doesn't support is passed over", () => {
    const { decision } = classify({
      lastFm: lastFm("Melodic Death Metal", ...popSongs),
      answers: [wikidata({ genres: ["pop music"] }), apple("Dance")],
    });
    assert.deepEqual(decision.genres, ["Dance"]);
  });

  test("a label many of the artist's songs carry gives way to their genres on Wikidata", () => {
    const techno = lastFm("Techno", "Techno", "Techno", "Techno");
    const answers = [apple("Reggae")];
    const given = (...genres: string[]) =>
      classify({ lastFm: techno, answers: [...answers, wikidata({ genres })] }).decision.genres;
    assert.deepEqual(given("reggae", "ska"), ["Reggae"]);
    assert.deepEqual(given("reggae", "house music"), ["Techno"]);
    // Wikidata has nobody's genres, or none Wave has a label for: the artist's songs tell.
    assert.deepEqual(given(), ["Techno"]);
    assert.deepEqual(given("Christmas carol"), ["Techno"]);
    // A broad label says too little to be wrong.
    const pop = { lastFm: lastFm("Pop"), answers: [wikidata({ genres: ["reggae"] })] };
    assert.equal(classify(pop).decision.outcome, "confirmed");
  });

  test("then the artist's style, Apple's artist genre and Deezer's album, all probable", () => {
    const style = wikidata({ genres: ["synth-pop"] });
    const supported = lastFm(null, ...Array.from({ length: 5 }, () => "Synthpop"));
    const all = [deezer(["Rock"]), appleArtist("Reggae"), style];
    const first = classify({ answers: all, lastFm: supported });
    assert.equal(first.decision.outcome, "provisional");
    assert.equal(first.beside?.origin, "wikidata-artist");
    assert.equal(first.beside?.confirmed, false);
    const withoutStyle = classify({ answers: all.slice(0, 2) });
    assert.equal(withoutStyle.beside?.genre, "Reggae");
    const deezerOnly = classify({ answers: all.slice(0, 1) });
    assert.equal(deezerOnly.beside?.genre, "Rock");
    for (const { decision } of [first, withoutStyle, deezerOnly])
      assert.deepEqual(shownGenresOf(decision), []);
  });

  test("a confirmed genre takes a probable one's place", () => {
    const answers = [deezer(["Rock"])];
    assert.deepEqual(classify({ answers }).beside, {
      genre: "Rock",
      confirmed: false,
      origin: "deezer-album",
    });
    const after = classify({ answers: [...answers, apple("Reggae")] });
    assert.deepEqual(shownGenresOf(after.decision), ["Reggae"]);
    assert.equal(after.beside, null);
  });

  test("Deezer's genres can be left out while its match still proves the artist", () => {
    const sources = [withoutGenres(DEEZER_GENRE_SOURCE), ...GENRE_SOURCES.slice(1)];
    const step = classify({ answers: [deezer(["Rock"])] }, sources);
    assert.equal(step.decision.outcome, "unknown");
    assert.notEqual(genreClassificationVersion(sources), genreClassificationVersion());
  });
});

describe("a broad genre", () => {
  test("is told apart from a style, alone or joined", () => {
    for (const label of ["Pop", "Hip-Hop/Rap", "música latina", "R&B", "Pop/Rock"])
      assert.ok(isBroadGenre(label), label);
    for (const label of ["Metalcore", "Bossa Nova", "Pop/Metalcore"])
      assert.ok(!isBroadGenre(label), label);
    assert.ok(isSameGenreLabel("Hip-Hop", "hip hop"));
    assert.ok(!isSameGenreLabel("Rock", "Pop"));
  });

  test("never takes a precise one's place, from whichever source", () => {
    const precise = classify({ lastFm: lastFm("Rock"), answers: [apple("Grunge")] });
    assert.deepEqual(precise.decision.genres, ["Grunge"]);
    const tagged = classify({
      fileTag: ["Grunge"],
      lastFm: lastFm("Rock"),
      answers: [apple("Pop")],
    });
    assert.deepEqual([tagged.decision.genres, tagged.beside], [["Grunge"], null]);
  });

  test("keeps the tag and gets the first precise genre beside it, confirmed before probable", () => {
    const confirmed = classify({
      fileTag: ["Pop"],
      answers: [stated("electropop"), apple("Synthpop"), appleArtist("Reggae")],
    });
    assert.deepEqual(confirmed.decision.genres, ["Pop"]);
    assert.equal(confirmed.decision.reason, "fileTag");
    assert.deepEqual(confirmed.beside, {
      genre: "Synthpop",
      confirmed: true,
      origin: "deezer-album",
    });
    const probable = classify({ fileTag: ["Pop"], answers: [deezer(["Reggae"])] });
    assert.deepEqual(probable.decision.genres, ["Pop"]);
    assert.equal(probable.beside?.confirmed, false);
    const none = classify({ fileTag: ["Pop"], answers: [apple("Rock")] });
    assert.equal(none.beside, null);
  });

  test("a genre the listener picked is kept, broad or not", () => {
    const step = classify({ manualPrimary: "Pop", answers: [apple("Synthpop")] });
    assert.deepEqual(step.decision.genres, ["Pop"]);
    assert.equal(step.decision.reason, "manualPrimary");
  });
});

describe("a tag that is a refused Last.fm label", () => {
  const refused = {
    fileTag: ["Melodic Death Metal"],
    lastFm: lastFm("Melodic Death Metal", ...popSongs),
  };
  const pop = wikidata({ genres: ["pop music"] });

  test("is offered the genre another source confirms", () => {
    const step = classify({ ...refused, answers: [pop, apple("Dance")] });
    assert.equal(step.replacesTag, true);
    assert.deepEqual([step.beside?.genre, step.beside?.confirmed], ["Dance", true]);
    assert.deepEqual(step.decision.genres, ["Melodic Death Metal"]);
  });

  test("stays when there is none, or only a probable one", () => {
    for (const answers of [[pop], [pop, deezer(["Dance"])]]) {
      const step = classify({ ...refused, answers });
      assert.equal(step.replacesTag, false);
      assert.deepEqual(step.decision.genres, ["Melodic Death Metal"]);
    }
  });

  test("one the artist's songs carry is the listener's, whatever Wikidata says", () => {
    const tag = { fileTag: ["Techno"], lastFm: lastFm("Techno", "Techno", "Techno") };
    const answers = [wikidata({ genres: ["reggae"] }), apple("Reggae")];
    const step = classify({ ...tag, answers });
    assert.deepEqual([step.replacesTag, step.beside, step.ask], [false, null, []]);
  });

  test("another precise tag is the listener's, and stays", () => {
    const step = classify({ ...refused, fileTag: ["Metalcore"], answers: [pop, apple("Dance")] });
    assert.deepEqual([step.replacesTag, step.beside, step.ask], [false, null, []]);
  });
});

describe("the artist's most common precise Last.fm label", () => {
  const rows = ["Rock", "Rock", "Rock", "Grunge", "Grunge", "Post-Grunge"];
  const rock = wikidata({ genres: ["rock music"] });
  const beside = (input: Partial<GenreClassificationInput>) =>
    classify({ fileTag: ["Rock"], answers: [rock], lastFm: lastFm(null, ...rows), ...input })
      .beside;

  test("is a probable style beside a broad tag of its family", () => {
    assert.deepEqual(beside({}), { genre: "Grunge", confirmed: false, origin: "last.fm-artist" });
    // The song's own refused or missing label changes nothing.
    assert.equal(beside({ lastFm: lastFm("Rock", ...rows) })?.genre, "Grunge");
  });

  test("isn't given outside the tag's family, or outside the artist's on Wikidata", () => {
    const both = wikidata({ genres: ["rock music", "pop music"] });
    assert.equal(beside({ fileTag: ["Pop"], answers: [both] }), null);
    assert.equal(beside({ answers: [wikidata({ genres: ["pop music"] })] }), null);
    assert.equal(beside({ answers: [] }), null);
  });

  test("comes after the artist's style on Wikidata, and before Apple's and Deezer's", () => {
    const styled = wikidata({ genres: ["rock music", "hard rock"] });
    assert.equal(beside({ answers: [styled] })?.genre, "Hard Rock");
    assert.equal(
      beside({ answers: [rock, appleArtist("Punk Rock"), deezer(["Hard Rock"])] })?.genre,
      "Grunge",
    );
  });

  test("is carried by at least two songs", () => {
    assert.equal(beside({ lastFm: lastFm(null, "Rock", "Grunge", "Hard Rock") }), null);
  });

  test("a confirmed broad genre stands in for a missing tag", () => {
    const step = beside({ fileTag: [], answers: [rock, apple("Rock")] });
    assert.equal(step?.genre, "Grunge");
    assert.equal(beside({ fileTag: [], answers: [rock, apple("Pop")] }), null);
  });

  test("isn't given for an uploader's credit", () => {
    const upload = { ...recording, credit: "Neon Covers" };
    assert.equal(beside({ recording: upload }), null);
  });
});

describe("what is asked", () => {
  const names = (input: Partial<GenreClassificationInput>) =>
    classify(input).ask.map(({ source }) => source);
  const askArtist = { catalogue: "deezer", id: 5 } as const;

  test("a precise tag, or a confirmed precise genre, asks nothing", () => {
    assert.deepEqual(names({ fileTag: ["Grunge"] }), []);
    assert.deepEqual(names({ lastFm: lastFm("Grunge", "Rock", "Rock") }), []);
  });

  test("a broad-tagged song asks Apple only after Deezer and Wikidata gave no precise genre", () => {
    const fileTag = ["Pop"];
    assert.deepEqual(names({ fileTag }), ["deezer"]);
    assert.deepEqual(names({ fileTag, answers: [deezer()], artistKnown: true, askArtist }), [
      "wikidata",
    ]);
    const known = { fileTag, artistKnown: true };
    assert.deepEqual(names({ ...known, answers: [deezer(), wikidata({})] }), ["apple"]);
    assert.deepEqual(names({ ...known, answers: [deezer(), stated("synth-pop")] }), []);
    // Another song already proved the artist: a tagged song asks Deezer last, for its genre.
    assert.deepEqual(names({ ...known, askArtist }), ["wikidata"]);
    assert.deepEqual(names({ ...known, answers: [wikidata({})] }), ["apple"]);
    assert.deepEqual(names({ ...known, answers: [wikidata({}), apple()] }), ["deezer"]);
    assert.ok(names({ artistKnown: true, askArtist }).includes("deezer"));
    // Apple's artist genre isn't worth a request for a song that has a genre.
    assert.deepEqual(names({ ...known, answers: [deezer(), wikidata({}), apple()] }), []);
  });

  test("an older answer is asked again only while nothing proves the artist", () => {
    const answers = [deezer(["Pop"], "deezer/1")];
    assert.ok(names({ answers }).includes("deezer"));
    assert.ok(!names({ answers, artistKnown: true }).includes("deezer"));
    const confirmed = [...answers, apple("Reggae")];
    assert.deepEqual(names({ answers: confirmed }), []);
  });
});
