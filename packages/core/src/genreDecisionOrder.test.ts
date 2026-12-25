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

describe("a song tagged Soul & Funk", () => {
  const tagged = (credit: string, input: Partial<GenreClassificationInput> = {}) =>
    classify({ recording: { ...recording, credit }, fileTag: ["Soul & Funk"], ...input });
  const funk = { genre: "Brazilian Funk", confirmed: false, origin: "names" };

  test("by an MC is probably Brazilian funk before any source answers", () => {
    const step = tagged("MC Farolzin");
    assert.deepEqual(step.beside, funk);
    assert.notEqual(step.ask.length, 0);
    assert.equal(tagged("Aurora Lane").beside, null);
  });

  test("is told by the name a catalogue gives the artist too", () => {
    const named = (name: string) => {
      const answer = apple("Funk");
      assert.ok(answer.source === "apple");
      const finding = { ...answer.finding, artist: { id: 3, name } };
      return tagged("Farolzin", { answers: [{ ...answer, finding }] }).beside;
    };
    assert.equal(named("Mc Farolzin")?.genre, "Brazilian Funk");
    // "Funk" says no more than the tag, so it never files the song under American funk.
    assert.equal(named("Farolzin"), null);
  });

  test("keeps a style another source gives", () => {
    assert.equal(
      tagged("MC Farolzin", { answers: [stated("reggaeton")] }).beside?.genre,
      "Reggaeton",
    );
  });
});

describe("what the listener's other songs by the artist say", () => {
  const known = (title: string, ...genres: string[]) => ({ title, credit: "Zara Larsson", genres });
  const rock = [known("A", "Rock"), known("B", "Rock"), known("C", "Alternative Rock")];

  test("is a probable genre when no source gives one", () => {
    const { decision, beside } = classify({ library: rock });
    assert.equal(decision.outcome, "provisional");
    assert.deepEqual(beside, { genre: "Rock", confirmed: false, origin: "library-artist" });
    assert.deepEqual(shownGenresOf(decision), []);
  });

  test("comes after every source, still asks them, and never goes beside a tag", () => {
    assert.equal(
      classify({ library: rock, answers: [appleArtist("Reggae")] }).beside?.genre,
      "Reggae",
    );
    assert.deepEqual(classify({ library: rock }).ask, classify({}).ask);
    const styled = [known("A", "Synthpop"), known("B", "Synthpop")];
    assert.equal(classify({ library: styled, fileTag: ["Pop"] }).beside, null);
  });

  test("needs two other songs that agree on a family", () => {
    const beside = (...library: ReturnType<typeof known>[]) => classify({ library }).beside;
    assert.equal(beside(known("A", "Rock")), null);
    assert.equal(beside(known("A", "Rock"), known("Lush Life", "Rock")), null);
    assert.equal(beside(known("A", "Rock"), known("B", "Reggae"), known("C", "Jazz")), null);
    assert.equal(beside(known("A", "Films/Games"), known("B", "Films/Games")), null);
  });

  test("a soundtrack among the artist's albums isn't their genre", () => {
    const album = deezer();
    assert.ok(album.source === "deezer");
    const finding = {
      ...album.finding,
      artistAlbumGenres: [["Filmes/Games", "Trilhas de filmes"]],
    };
    const answers = [{ ...album, finding }];
    assert.equal(classify({ answers }).beside, null);
    assert.equal(classify({ answers, library: rock }).beside?.genre, "Rock");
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
    assert.equal(step.offer, "Dance");
    assert.deepEqual([step.beside?.genre, step.beside?.confirmed], ["Dance", true]);
    assert.deepEqual(step.decision.genres, ["Melodic Death Metal"]);
  });

  test("is offered nothing while the artist's genres are still to come", () => {
    const askArtist = { catalogue: "deezer", id: 5 } as const;
    const step = classify({ ...refused, answers: [apple("Dance")], artistKnown: true, askArtist });
    assert.deepEqual([step.replacesTag, step.offer], [false, null]);
    assert.deepEqual(
      step.ask.map(({ source }) => source),
      ["wikidata"],
    );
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

describe("a specific Last.fm label before the artist's genres on Wikidata are known", () => {
  const askArtist = { catalogue: "deezer", id: 5 } as const;
  const techno = lastFm("Techno", "Techno", "Techno");
  const asked = (input: Partial<GenreClassificationInput>, sources = GENRE_SOURCES) =>
    classify(input, sources).ask.map(({ source }) => source);

  test("is only probable, and what tells the artist is asked: Deezer, Apple, then Wikidata", () => {
    const first = classify({ lastFm: techno });
    assert.equal(first.decision.outcome, "provisional");
    assert.deepEqual(first.beside, { genre: "Techno", confirmed: false, origin: "last.fm" });
    assert.deepEqual(asked({ lastFm: techno }).slice(0, 2), ["deezer", "apple"]);
    const known = { lastFm: techno, artistKnown: true, askArtist };
    assert.equal(asked(known)[0], "wikidata");
    assert.equal(classify(known).decision.outcome, "provisional");
    // A precise genre another source confirms doesn't settle the label, which comes first.
    assert.deepEqual(asked({ ...known, answers: [apple("Reggae")] }), ["wikidata"]);
  });

  test("the answers come to one decision, whichever came first", () => {
    const reggae = wikidata({ genres: ["reggae"] });
    const before = classify({ lastFm: techno, artistKnown: true, askArtist });
    const after = classify({ lastFm: techno, artistKnown: true, answers: [reggae] });
    assert.notEqual(before.ask.length, 0);
    assert.notDeepEqual(after.decision.genres, ["Techno"]);
  });

  test("is confirmed by the artist's songs once nobody on Wikidata is the artist", () => {
    const nobody = { ...deezer(), finding: { ...deezer().finding, artist: null } };
    for (const input of [
      { answers: [nobody, apple()] as GenreSourceAnswer[] },
      { answers: [deezer()], artistKnown: true },
    ]) {
      const step = classify({ lastFm: techno, ...input });
      assert.deepEqual([step.decision.outcome, step.ask], ["confirmed", []]);
    }
    const without = GENRE_SOURCES.filter((source) => source.artist !== true);
    assert.equal(classify({ lastFm: techno }, without).decision.outcome, "confirmed");
  });

  test("without the artist's songs behind it says nothing yet; a broad one needs no answer", () => {
    assert.equal(classify({ lastFm: lastFm("Techno") }).decision.outcome, "unknown");
    assert.equal(classify({ lastFm: lastFm("Pop") }).decision.outcome, "confirmed");
  });
});

describe("the genre Library Health offers in a tag's place", () => {
  const dated = (label: string, ...others: string[]) => ({
    ...lastFm(label, ...others),
    dated: true,
  });
  const known = [wikidata({ genres: ["techno"] })];
  const offer = (input: Partial<GenreClassificationInput>) => classify(input).offer;

  test("is the Last.fm label that fits the artist and isn't the tag", () => {
    const techno = { fileTag: ["Rock"], lastFm: dated("Techno") };
    assert.equal(offer({ ...techno, answers: known }), "Techno");
    assert.equal(offer({ ...techno, fileTag: ["Grunge"], answers: known }), "Techno");
    assert.equal(offer({ ...techno, fileTag: ["Rock", "techno"], answers: known }), null);
    assert.equal(offer({ ...techno, answers: [wikidata({ genres: ["reggae"] })] }), null);
    assert.equal(offer({ ...techno, fileTag: [], answers: known }), null);
    assert.equal(offer({ ...techno, manualPrimary: "Rock", answers: known }), null);
  });

  test("waits for the artist's genres, asking nothing for a precise tag", () => {
    const songs = dated("Techno", "Techno", "Techno");
    const step = classify({ fileTag: ["Grunge"], lastFm: songs });
    assert.deepEqual([step.offer, step.ask, step.unsettled], [null, [], true]);
    assert.equal(classify({ fileTag: ["techno"], lastFm: songs }).unsettled, false);
  });

  test("needs a known year, and a broad label never takes a precise tag's place", () => {
    assert.equal(offer({ fileTag: ["Rock"], lastFm: lastFm("Techno"), answers: known }), null);
    assert.equal(offer({ fileTag: ["Rock"], lastFm: dated("Pop") }), "Pop");
    assert.equal(offer({ fileTag: ["Grunge"], lastFm: dated("Pop") }), null);
  });
});

test("the artist's other Last.fm labels alone give a broad-tagged song no style", () => {
  const labels = lastFm(null, "Rock", "Grunge", "Grunge", "Grunge");
  const answers = [wikidata({ genres: ["rock music"] })];
  assert.equal(classify({ fileTag: ["Rock"], answers, lastFm: labels }).beside, null);
  assert.equal(classify({ answers: [...answers, apple("Rock")], lastFm: labels }).beside, null);
});

describe("what is asked", () => {
  const names = (input: Partial<GenreClassificationInput>) =>
    classify(input).ask.map(({ source }) => source);
  const askArtist = { catalogue: "deezer", id: 5 } as const;

  test("a precise tag, or a confirmed precise genre, asks nothing", () => {
    assert.deepEqual(names({ fileTag: ["Grunge"] }), []);
    const answers = [wikidata({ genres: ["grunge"] })];
    assert.deepEqual(names({ lastFm: lastFm("Grunge"), answers }), []);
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
