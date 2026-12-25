import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPLE_GENRE_SOURCE,
  DEEZER_GENRE_SOURCE,
  WIKIDATA_GENRE_SOURCE,
  catalogueArtistOf,
  classifyGenre,
  genreArtistIds,
  genreArtistKey,
  genreArtistStep,
  wikidataArtistGenres,
  wikidataArtistGenresQuery,
  wikidataGenreLabel,
  type CatalogueArtist,
  type GenreRecording,
  type GenreSourceAnswer,
  type WikidataArtistGenres,
} from "./index.ts";

const recording = (title: string, credit = "Zara Larsson", album = "So Good"): GenreRecording => ({
  title,
  credit,
  album,
  durationMs: 200_000,
});

const zara: WikidataArtistGenres = {
  known: true,
  genres: ["pop music", "electropop", "dance-pop"],
  songs: [
    { titles: ["Lush Life", "ラッシュ・ライフ"], genres: ["pop music"], performers: 1 },
    { titles: ["My Heart Will Go On"], genres: ["pop music"], performers: 4 },
    { titles: ["Girls Like"], genres: ["deep house"], performers: 2 },
    { titles: ["Never Forget You (Remix)"], genres: ["house music"], performers: 1 },
  ],
};

const wikidata = (finding: Partial<WikidataArtistGenres> = {}): GenreSourceAnswer => ({
  source: "wikidata",
  version: WIKIDATA_GENRE_SOURCE.version,
  checkedAt: 1,
  finding: { ...zara, ...finding },
});

const decide = (
  song: GenreRecording,
  finding?: Partial<WikidataArtistGenres>,
  others: readonly string[] = [],
) =>
  classifyGenre({
    recording: song,
    answers: [wikidata(finding)],
    lastFm: { label: null, others },
  }).decision;

describe("the genre a song states on Wikidata", () => {
  test("confirms the recording, under any of its titles and Wave's label", () => {
    for (const title of [
      "Lush Life",
      "lush life (Official Video)",
      "Zara Larsson - Lush Life",
      "Lush Life - Remastered 2020",
      "ラッシュ・ライフ",
    ]) {
      const decision = decide(recording(title));
      assert.equal(decision.outcome, "confirmed", title);
      assert.deepEqual(decision.genres, ["Pop"], title);
      assert.deepEqual(
        decision.evidence.map((used) => [used.source, used.scope]),
        [["wikidata", "recording"]],
      );
    }
  });

  test("confirms a title written in two scripts, but not its other versions", () => {
    const songs = [{ titles: ["Spring Day", "봄날"], genres: ["K-pop"], performers: 1 }];
    const by = (title: string) => decide(recording(title, "BTS", "Wings"), { songs }).genres;
    assert.deepEqual(by("봄날 (Spring Day)"), ["K-Pop"]);
    assert.deepEqual(by("봄날 (Spring Day) (Remix)"), []);
    assert.deepEqual(by("봄날 (Autumn Day)"), []);
  });

  test("isn't confirmed for a remix, a live version, a cover or another version", () => {
    for (const song of [
      recording("Lush Life (Alex Adair Remix)"),
      recording("Lush Life (Alex Adair Edit)"),
      recording("Lush Life - Live"),
      recording("Lush Life", "Zara Larsson", "Live in Stockholm"),
      recording("Lush Life (Piano)"),
      recording("Lush Life (Slowed)"),
      recording("Lush Life (Cover)"),
      recording("Lush Life (Mashup)"),
      recording("Never Forget You"),
      recording("Never Forget You (Someone Else Remix)"),
    ])
      assert.equal(decide(song).outcome, "unknown", `${song.title} on ${song.album}`);
    assert.deepEqual(decide(recording("Never Forget You (Remix)")).genres, ["House"]);
  });

  test("isn't confirmed for one performer of a song several recorded, but is for its duet", () => {
    assert.equal(decide(recording("My Heart Will Go On")).outcome, "unknown");
    assert.equal(decide(recording("Girls Like")).outcome, "unknown");
    assert.deepEqual(decide(recording("Girls Like (feat. Zara Larsson)", "Tinie Tempah")).genres, [
      "Deep House",
    ]);
  });

  test("a name that isn't a music genre gives nothing", () => {
    const songs = [
      { titles: ["Lush Life"], genres: ["Christmas music", "drama film"], performers: 1 },
    ];
    assert.equal(decide(recording("Lush Life"), { songs }).outcome, "unknown");
  });
});

describe("wikidataGenreLabel", () => {
  test("reads Wikidata's names as Wave's labels, and drops the others", () => {
    const labels: Record<string, string | null> = {
      "heavy metal music": "Heavy Metal",
      "nu metal": "Nu Metal",
      "hip-hop": "Hip Hop",
      "East Coast hip-hop": "Hip-Hop",
      "pop rap": "Hip-Hop",
      "contemporary R&B": "Contemporary R&B",
      "alternative R&B": "R&B",
      "electronic dance music": "EDM",
      "progressive house": "House",
      "glam rock": "Rock",
      "Latin trap": "Trap",
      "música popular brasileira": "Música Popular Brasileira",
      "funk carioca": "Funk Carioca",
      "gospel music": "Gospel",
      "Christmas music": null,
      "popular music": null,
      "new age music": null,
      "protest song": null,
      telenovela: null,
      "documentary film": null,
    };
    for (const [name, label] of Object.entries(labels))
      assert.equal(wikidataGenreLabel(name), label, name);
  });
});

describe("the artist's style", () => {
  const unlisted = recording("Unlisted Song");

  test("is probable, ranked by the artist's songs in the Last.fm index, broad ones last", () => {
    const genres = ["pop music", "nu metal", "jazz", "rap metal"];
    const index = ["Nu Metal", "Nu Metal", "Nu Metal", "Pop", "Pop"];
    const decision = decide(unlisted, { genres }, index);
    assert.equal(decision.outcome, "provisional");
    assert.equal(decision.reason, "artistOnly");
    assert.deepEqual(decision.genres, ["Nu Metal", "Rap Metal", "Pop"]);
  });

  test("isn't given without support", () => {
    assert.equal(decide(unlisted).outcome, "unknown");
    assert.equal(decide(unlisted, {}, ["Jazz", "Jazz", "Jazz"]).outcome, "unknown");
    // One stray tag among many of another family isn't support.
    assert.equal(
      decide(unlisted, {}, ["Pop", ...Array.from({ length: 9 }, () => "Jazz")]).outcome,
      "unknown",
    );
  });

  test("needs its family in the tag or in the artist's songs, not two stray labels", () => {
    const genres = ["pop music", "synth-pop", "jazz"];
    const index = ["Jazz", "Jazz", ...Array.from({ length: 10 }, () => "Reggae")];
    assert.equal(decide(unlisted, { genres }, index).outcome, "unknown");
    const tagged = classifyGenre({
      recording: unlisted,
      fileTag: ["Pop"],
      answers: [wikidata({ genres })],
      lastFm: { label: null, others: index },
    });
    assert.equal(tagged.beside?.genre, "Synthpop");
  });

  test("isn't given for an uploader's credit", () => {
    assert.equal(decide(recording("Song", "Neon Covers"), {}, ["Pop", "Pop"]).outcome, "unknown");
  });
});

describe("the artist Wikidata is asked about", () => {
  const deezer = (id: number, name: string): GenreSourceAnswer => ({
    source: "deezer",
    version: DEEZER_GENRE_SOURCE.version,
    checkedAt: 1,
    finding: { albumId: 1, albumGenres: [], artistAlbumGenres: [], artist: { id, name } },
  });
  const apple = (id: number, name: string): GenreSourceAnswer => ({
    source: "apple",
    version: APPLE_GENRE_SOURCE.version,
    checkedAt: 1,
    finding: { trackIds: [1], genreNames: [], artist: { id, name } },
  });
  const song = recording("Night Drive", "Aurora Lane");
  const other = (catalogue: "deezer" | "apple", id: number, name = "Aurora Lane") => ({
    catalogue,
    id,
    name,
  });

  test("is the one a match credits as the recording's lead artist", () => {
    const matched = { id: 5, name: "AURORA LANE" };
    assert.deepEqual(catalogueArtistOf(song, matched), matched);
    assert.equal(catalogueArtistOf(recording("Night Drive", "Duda & Aurora Lane"), matched), null);
    assert.equal(catalogueArtistOf(recording("Night Drive", "Neon Covers"), matched), null);
    const bts = { id: 7, name: "BTS" };
    assert.deepEqual(catalogueArtistOf(recording("봄날", "BTS (방탄소년단)"), bts), bts);
    const duo = { id: 6, name: "Simon & Garfunkel" };
    assert.deepEqual(catalogueArtistOf(recording("The Boxer", "Simon & Garfunkel"), duo), duo);
  });

  test("is known by the recording's own ids, Deezer's first, else by another song's", () => {
    assert.deepEqual(genreArtistIds(song, [apple(8, "Aurora Lane"), deezer(5, "Aurora Lane")]), [
      { catalogue: "deezer", id: 5 },
      { catalogue: "apple", id: 8 },
    ]);
    assert.deepEqual(genreArtistIds(song, [], [other("deezer", 5)]), [
      { catalogue: "deezer", id: 5 },
    ]);
    assert.deepEqual(genreArtistIds(song, [apple(8, "Aurora Lane")], [other("deezer", 5)]), [
      { catalogue: "apple", id: 8 },
    ]);
  });

  test("is nobody by name alone, nor when two homonyms share the name", () => {
    assert.deepEqual(genreArtistIds(song, []), []);
    assert.deepEqual(genreArtistIds(song, [], [other("deezer", 5), other("deezer", 9)]), []);
    assert.deepEqual(genreArtistIds(song, [], [other("deezer", 5, "Aurora")]), []);
    // An answer kept before the artist's id was.
    const { artist: _, ...older } = (deezer(5, "") as { finding: { artist?: unknown } }).finding;
    assert.deepEqual(
      genreArtistIds(song, [{ ...deezer(5, ""), finding: older } as GenreSourceAnswer]),
      [],
    );
    assert.equal(genreArtistKey(recording("Song", "Neon Covers")), null);
  });

  test("the next id is asked only when Wikidata has nobody by the first", () => {
    const ids: CatalogueArtist[] = [
      { catalogue: "deezer", id: 5 },
      { catalogue: "apple", id: 8 },
    ];
    const step = (answers: Record<string, GenreSourceAnswer>) =>
      genreArtistStep(ids, WIKIDATA_GENRE_SOURCE, ({ catalogue }) => answers[catalogue] ?? null);
    const nobody = wikidata({ known: false, genres: [], songs: [] });
    assert.deepEqual(step({}), { answer: null, ask: ids[0] });
    assert.deepEqual(step({ deezer: wikidata() }), { answer: wikidata(), ask: null });
    assert.deepEqual(step({ deezer: nobody }), { answer: null, ask: ids[1] });
    assert.deepEqual(step({ deezer: nobody, apple: nobody }), { answer: null, ask: null });
  });

  test("Wikidata isn't asked without an artist to ask about", () => {
    const sources = [WIKIDATA_GENRE_SOURCE];
    assert.deepEqual(classifyGenre({ recording: song, answers: [] }, sources).ask, []);
    const askArtist: CatalogueArtist = { catalogue: "deezer", id: 5 };
    assert.deepEqual(
      classifyGenre({ recording: song, answers: [], askArtist }, sources).ask,
      sources,
    );
  });
});

describe("Wikidata's request and answer", () => {
  test("names the artist by catalogue id and nothing else", () => {
    const query = wikidataArtistGenresQuery({ catalogue: "deezer", id: 4331004 });
    assert.match(query!, /wdt:P2722 "4331004"/);
    assert.match(wikidataArtistGenresQuery({ catalogue: "apple", id: 7 })!, /wdt:P2850 "7"/);
    assert.equal(wikidataArtistGenresQuery({ catalogue: "deezer", id: 1.5 }), null);
  });

  const entity = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });
  const answer = (...bindings: object[]) => ({ results: { bindings } });
  const artistRow = (id = "Q1") => ({
    item: entity(id),
    genres: { value: "pop music\nelectropop" },
    titles: { value: "" },
    performers: { value: "0" },
  });

  test("gives the artist's genres and each song's", () => {
    const song = {
      item: entity("Q1"),
      song: entity("Q2"),
      genres: { value: "pop music" },
      titles: { value: "Lush Life\nLush Life\nラッシュ・ライフ" },
      performers: { value: "1" },
    };
    assert.deepEqual(wikidataArtistGenres(answer(artistRow(), song)), {
      known: true,
      genres: ["pop music", "electropop"],
      songs: [{ titles: ["Lush Life", "ラッシュ・ライフ"], genres: ["pop music"], performers: 1 }],
    });
  });

  test("is nobody without a row or with two artists under one id, and null when unreadable", () => {
    const nobody = { known: false, genres: [], songs: [] };
    assert.deepEqual(wikidataArtistGenres(answer()), nobody);
    assert.deepEqual(wikidataArtistGenres(answer(artistRow("Q1"), artistRow("Q3"))), nobody);
    assert.equal(wikidataArtistGenres({ error: "busy" }), null);
  });
});
