import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPLE_GENRE_SOURCE,
  DEEZER_GENRE_SOURCE,
  GENRE_HOST_PAUSE_MS,
  GENRE_HOST_READY,
  GENRE_SOURCES,
  catalogueOf,
  classifyGenre,
  decideGenre,
  genreClaimsOf,
  genreClassificationVersion,
  genreHostAfter,
  genreHostOpen,
  genrePassOrder,
  genreRecordingKey,
  shownGenresOf,
  type DeezerGenreFinding,
  type GenreRecording,
  type GenreSourceAnswer,
} from "./index.ts";

const song: GenreRecording = {
  title: "Night Drive",
  credit: "Aurora Lane",
  album: "Neon Roads",
  durationMs: 200_000,
};

const deezer = (
  finding: Partial<DeezerGenreFinding>,
  version = DEEZER_GENRE_SOURCE.version,
): GenreSourceAnswer => ({
  source: "deezer",
  version,
  checkedAt: 1,
  finding: { albumId: 7, albumGenres: [], artistAlbumGenres: [], ...finding },
});

describe("classifyGenre", () => {
  test("a Deezer album alone is a provisional hint with its evidence", () => {
    const { decision, ask } = classifyGenre(
      { recording: song, answers: [deezer({ albumGenres: ["Eletrônica", "Pop"] })] },
      [DEEZER_GENRE_SOURCE, APPLE_GENRE_SOURCE],
    );
    assert.equal(decision.outcome, "provisional");
    assert.equal(decision.reason, "albumOnly");
    assert.deepEqual(decision.genres, ["Eletrônica", "Pop"]);
    assert.deepEqual(
      decision.evidence.map((used) => [used.source, used.scope, used.version]),
      [["deezer", "albumEdition", DEEZER_GENRE_SOURCE.version]],
    );
    assert.deepEqual(ask, [APPLE_GENRE_SOURCE]);
  });

  test("an ambiguous funk name and an MC credit need the artist's lean or another source; Apple's Baile Funk confirms alone", () => {
    const mc: GenreRecording = { ...song, credit: "MC Faísca" };
    const soulFunk = deezer({ albumGenres: ["Soul & Funk"] });
    const alone = classifyGenre({ recording: mc, answers: [soulFunk] }).decision;
    assert.equal(alone.outcome, "provisional");
    assert.deepEqual(alone.genres, ["Brazilian Funk"]);
    const apple = (names: string[]): GenreSourceAnswer => ({
      source: "apple",
      version: APPLE_GENRE_SOURCE.version,
      checkedAt: 1,
      finding: { trackIds: [1], genreNames: names },
    });
    assert.equal(
      classifyGenre({ recording: mc, answers: [apple(["Funk"])] }).decision.outcome,
      "provisional",
    );
    const leaning = classifyGenre({
      recording: mc,
      answers: [apple(["Funk"])],
      library: [{ title: "Outra", credit: "MC Faísca", genres: ["Funk Carioca"] }],
    }).decision;
    assert.equal(leaning.outcome, "confirmed");
    assert.deepEqual(leaning.genres, ["Brazilian Funk"]);
    const baile = classifyGenre({ recording: mc, answers: [apple(["Baile Funk"])] }).decision;
    assert.equal(baile.outcome, "confirmed");
    assert.deepEqual(baile.genres, ["Baile Funk"]);
    // Another source naming Brazilian funk outright is the second signal for Deezer's name.
    const [claim] = genreClaimsOf(soulFunk, mc, [], [apple(["Baile Funk"])]);
    assert.deepEqual(claim?.genres, ["Brazilian Funk"]);
    assert.notEqual(claim?.edition, null);
    const [hint] = genreClaimsOf(soulFunk, mc, [], [apple(["Funk"])]);
    assert.equal(hint?.edition, null);
  });

  test("asks a source without an answer, or with one from an older version", () => {
    const sources = [DEEZER_GENRE_SOURCE];
    const ask = (answers: GenreSourceAnswer[]) =>
      classifyGenre({ recording: song, answers }, sources).ask;
    assert.deepEqual(ask([]), [DEEZER_GENRE_SOURCE]);
    assert.deepEqual(ask([deezer({}, "deezer/0")]), [DEEZER_GENRE_SOURCE]);
    assert.deepEqual(ask([deezer({})]), []);
  });

  test("the file tag and the listener's choice win, and nothing is asked", () => {
    const tagged = classifyGenre({ recording: song, fileTag: ["Jazz"], answers: [] });
    assert.equal(tagged.decision.reason, "fileTag");
    assert.deepEqual(tagged.decision.genres, ["Jazz"]);
    assert.deepEqual(tagged.ask, []);
    const chosen = classifyGenre({
      recording: song,
      manualPrimary: "Blues",
      fileTag: ["Jazz"],
      answers: [deezer({ albumGenres: ["Rock"] })],
    });
    assert.deepEqual(chosen.decision.genres, ["Blues"]);
    assert.deepEqual(chosen.ask, []);
  });

  test("a match with nothing found, or names that claim nothing, leaves it unknown", () => {
    assert.equal(
      classifyGenre({ recording: song, answers: [deezer({ albumId: null })] }).decision.outcome,
      "unknown",
    );
    assert.equal(
      classifyGenre({ recording: song, answers: [deezer({ albumGenres: ["Brasileira"] })] })
        .decision.outcome,
      "unknown",
    );
  });

  test("Soul & Funk from an MC with no second signal stays a Brazilian funk hint", () => {
    const { decision } = classifyGenre({
      recording: { ...song, credit: "MC Faísca" },
      answers: [deezer({ albumGenres: ["Soul & Funk"] })],
    });
    assert.equal(decision.outcome, "provisional");
    assert.deepEqual(decision.genres, [catalogueOf("en").discover.brazilianFunk]);
  });

  test("without album genres, the artist's usual genres are a provisional artist claim", () => {
    const { decision } = classifyGenre({
      recording: song,
      answers: [
        deezer({
          albumGenres: [],
          artistAlbumGenres: [["Rock", "Alternativo"], ["Rock"], ["Jazz"], []],
        }),
      ],
    });
    assert.equal(decision.outcome, "provisional");
    assert.equal(decision.reason, "artistOnly");
    assert.deepEqual(decision.genres, ["Rock"]);
    assert.deepEqual(
      decision.evidence.map((used) => [used.origin, used.scope]),
      [["deezer-artist", "artist"]],
    );
  });
});

describe("genreClassificationVersion", () => {
  test("changes with the rules or any source's version", () => {
    const current = genreClassificationVersion();
    assert.equal(current, genreClassificationVersion(GENRE_SOURCES));
    assert.notEqual(
      current,
      genreClassificationVersion([{ ...DEEZER_GENRE_SOURCE, version: "deezer/0" }]),
    );
  });
});

describe("shownGenresOf", () => {
  test("only a confirmed catalogue decision is shown; hints and local choices aren't", () => {
    const provisional = classifyGenre({
      recording: song,
      answers: [deezer({ albumGenres: ["Rock"] })],
    }).decision;
    assert.deepEqual(shownGenresOf(provisional), []);
    const confirmed = decideGenre({
      claims: [
        {
          source: "store",
          origin: "store",
          version: "1",
          rights: "terms",
          scope: "recording",
          reliable: true,
          genres: ["Rock"],
        },
      ],
    });
    assert.deepEqual(shownGenresOf(confirmed), ["Rock"]);
    const local = classifyGenre({ recording: song, fileTag: ["Jazz"], answers: [] }).decision;
    assert.deepEqual(shownGenresOf(local), []);
  });
});

describe("genreRecordingKey", () => {
  test("a Library copy and a stream of one recording share a key", () => {
    const file = genreRecordingKey({
      title: "Na Pista (feat. Duda)",
      credit: "MC Faísca",
      album: "Baile",
      durationMs: 150_000,
    });
    const stream = genreRecordingKey({
      title: "MC Faísca - Na Pista (Official Video)",
      credit: "Faísca, Duda",
      album: null,
      durationMs: 151_000,
    });
    assert.notEqual(file, null);
    assert.equal(file, stream);
  });

  test("every credited artist counts, in any order and alias", () => {
    const key = (title: string, credit: string) =>
      genreRecordingKey({ title, credit, album: null, durationMs: 180_000 });
    const both = key("Night Drive", "Aurora Lane & MC Faísca");
    assert.notEqual(both, null);
    assert.equal(key("Night Drive", "Faísca, Aurora Lane"), both);
    assert.equal(key("Night Drive (feat. Mc Faisca)", "Aurora Lane"), both);
    assert.equal(key("Night Drive", "Faísca x Aurora Lane"), both);
    assert.notEqual(key("Night Drive", "Aurora Lane"), both);
    assert.notEqual(key("Night Drive", "Aurora Lane & Duda"), both);
    assert.notEqual(
      key("Night Drive", "Aurora Lane & Duda"),
      key("Night Drive", "Aurora Lane & Lia"),
    );
  });

  test("another version is another recording, and nothing to key on gives null", () => {
    const studio = genreRecordingKey(song);
    assert.notEqual(studio, genreRecordingKey({ ...song, title: "Night Drive (Live)" }));
    assert.notEqual(studio, genreRecordingKey({ ...song, title: "Night Drive - Slowed" }));
    assert.equal(genreRecordingKey({ ...song, credit: "" }), null);
  });
});

describe("genrePassOrder", () => {
  test("most counted plays first, then the most recently played, then as given", () => {
    const order = genrePassOrder([
      { id: "a", countedPlays: 1, lastCountedAt: 5 },
      { id: "b", countedPlays: 9, lastCountedAt: 1 },
      { id: "c", countedPlays: 1, lastCountedAt: 8 },
      { id: "d", countedPlays: 0, lastCountedAt: null },
      { id: "e", countedPlays: 0, lastCountedAt: null },
    ]);
    assert.deepEqual(
      order.map((item) => item.id),
      ["b", "c", "a", "d", "e"],
    );
  });

  test("songs whose own genre may be wrong come before the most played", () => {
    const song = (id: string, countedPlays: number, ...ownGenres: string[]) => ({
      id,
      countedPlays,
      lastCountedAt: null,
      ownGenres,
    });
    const order = genrePassOrder([
      song("broad", 9, "Pop"),
      song("none", 8),
      song("precise", 1, "Melodic Death Metal"),
      song("either funk", 2, "Soul & Funk"),
    ]);
    assert.deepEqual(
      order.map((item) => item.id),
      ["either funk", "precise", "broad", "none"],
    );
  });
});

describe("genreHostAfter", () => {
  test("the third failure in a row pauses the host; an answer starts again", () => {
    let state = GENRE_HOST_READY;
    state = genreHostAfter(state, false, 0);
    state = genreHostAfter(state, false, 0);
    assert.ok(genreHostOpen(state, 0));
    state = genreHostAfter(state, true, 0);
    state = genreHostAfter(state, false, 0);
    state = genreHostAfter(state, false, 0);
    assert.ok(genreHostOpen(state, 0));
    state = genreHostAfter(state, false, 100);
    assert.ok(!genreHostOpen(state, 100));
    assert.ok(genreHostOpen(state, 100 + GENRE_HOST_PAUSE_MS));
  });

  test("a reopened host is paused again by one background failure or three others, until it answers", () => {
    const at = 100 + GENRE_HOST_PAUSE_MS;
    let state = { failures: 0, pausedUntil: at } as ReturnType<typeof genreHostAfter>;
    const once = genreHostAfter(state, false, at);
    const twice = genreHostAfter(once, false, at);
    assert.ok(genreHostOpen(twice, at));
    assert.ok(!genreHostOpen(genreHostAfter(twice, false, at), at));
    assert.ok(!genreHostOpen(genreHostAfter(once, false, at, true), at), "still on trial");
    state = genreHostAfter(state, false, at, true);
    assert.ok(!genreHostOpen(state, at));
    assert.ok(genreHostOpen(state, at + GENRE_HOST_PAUSE_MS));
    state = genreHostAfter(state, true, at + GENRE_HOST_PAUSE_MS);
    assert.deepEqual(state, GENRE_HOST_READY);
    assert.ok(genreHostOpen(genreHostAfter(state, false, 0, true), 0));
  });
});
