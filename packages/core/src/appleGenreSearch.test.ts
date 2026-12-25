import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPLE_GENRE_SOURCE,
  APPLE_SEARCH_REQUEST_GAP_MS,
  APPLE_SEARCH_REQUESTS_PER_MINUTE,
  DEEZER_GENRE_SOURCE,
  GENRE_SOURCES,
  WIKIDATA_GENRE_SOURCE,
  appleGenreClaims,
  appleSearchQueries,
  appleSearchUrl,
  appleSearchTracks,
  appleStrictGenreNames,
  healthAppleGenre,
  healthAppleGenreDecision,
  retryHealthAppleSearch,
  catalogueOf,
  classifyGenre,
  genreClaimsOf,
  genreHostOpen,
  genreHostRefusal,
  genreHostRefused,
  GENRE_HOST_PAUSE_MS,
  type AppleGenreFinding,
  type GenreRecording,
  type GenreSourceAnswer,
} from "./index.ts";

test("Health only writes an unambiguous known iTunes genre for the same recording", () => {
  const lookup = { artist: "BTS", title: "Dynamite", album: null, durationMs: 199000 };
  const hit = {
    album: null,
    credit: "BTS (\ubc29\ud0c4\uc18c\ub144\ub2e8)",
    title: "Dynamite",
    durationMs: 199000,
    trackId: 1,
    genreName: "K-Pop",
  };
  assert.equal(healthAppleGenre(lookup, [hit]), "K-Pop");
  assert.equal(
    healthAppleGenre({ ...lookup, artist: hit.credit }, [{ ...hit, credit: "BTS" }]),
    "K-Pop",
  );
  for (const change of [
    { durationMs: 203000 },
    { credit: "Another" },
    { title: "Dynamite (Remix)" },
    { genreName: "Brasileira" },
    { genreName: "Unknown Store Category" },
  ])
    assert.equal(healthAppleGenre(lookup, [{ ...hit, ...change }]), null);
  assert.equal(healthAppleGenre(lookup, [hit, { ...hit, genreName: "Dance" }]), null);
});

const song: GenreRecording = {
  title: "Night Drive",
  credit: "Aurora Lane",
  album: "Neon Roads",
  durationMs: 200_000,
};

const apple = (finding: Partial<AppleGenreFinding>): GenreSourceAnswer => ({
  source: "apple",
  version: APPLE_GENRE_SOURCE.version,
  checkedAt: 1,
  finding: { trackIds: [11], genreNames: [], ...finding },
});

const deezer = (albumGenres: readonly string[]): GenreSourceAnswer => ({
  source: "deezer",
  version: DEEZER_GENRE_SOURCE.version,
  checkedAt: 1,
  finding: { albumId: 7, albumGenres, artistAlbumGenres: [] },
});

/** An iTunes Search API track result. */
const track = (fields: Record<string, unknown>) => ({
  wrapperType: "track",
  kind: "song",
  trackId: 11,
  trackName: "Night Drive",
  artistName: "Aurora Lane",
  collectionName: "Neon Roads",
  trackTimeMillis: 201_000,
  primaryGenreName: "Pop",
  ...fields,
});

test("Health resolves iTunes conflicts only by a corroborated release", () => {
  const lookup = { ...song, artist: song.credit, trackNumber: 3, discNumber: 2 };
  const album = track({ trackNumber: 3, discNumber: 2 });
  const compilation = track({
    trackId: 12,
    collectionName: "Compilation",
    trackNumber: 3,
    discNumber: 2,
    primaryGenreName: "Rock",
  });
  const tracks = appleSearchTracks({ results: [album, compilation] })!;
  assert.equal(healthAppleGenre(lookup, tracks), "Pop");
  assert.equal(healthAppleGenre(lookup, tracks.toReversed()), "Pop");
  for (const change of [
    { album: null },
    { album: "Neon Roads (Deluxe)" },
    { trackNumber: null },
    { discNumber: null },
    { discNumber: 1 },
    { trackNumber: 4 },
  ])
    assert.equal(healthAppleGenreDecision({ ...lookup, ...change }, tracks).reason, "conflict");
  for (const change of [
    { collectionName: null },
    { trackNumber: 0 },
    { discNumber: "2" },
    { discNumber: 1 },
    { trackNumber: 4 },
  ])
    assert.equal(
      healthAppleGenreDecision(
        lookup,
        appleSearchTracks({ results: [{ ...album, ...change }, compilation] })!,
      ).reason,
      "conflict",
    );
  const tie = { ...compilation, collectionName: song.album };
  assert.equal(
    healthAppleGenreDecision(lookup, appleSearchTracks({ results: [album, tie] })!).reason,
    "conflict",
  );
});

test("Health distinguishes empty searches, identity misses and unusable labels", () => {
  const lookup = { ...song, artist: song.credit };
  const decide = (...results: ReturnType<typeof track>[]) =>
    healthAppleGenreDecision(lookup, appleSearchTracks({ results })!);
  assert.equal(retryHealthAppleSearch(decide()), true);
  assert.equal(retryHealthAppleSearch(decide(track({ trackTimeMillis: 210000 }))), true);
  assert.equal(retryHealthAppleSearch(decide(track({}))), false);
  assert.equal(
    retryHealthAppleSearch(decide(track({ primaryGenreName: "Unknown Store Category" }))),
    false,
  );
  assert.equal(retryHealthAppleSearch(decide(track({ primaryGenreName: "Brasileira" }))), false);
  assert.equal(
    retryHealthAppleSearch(decide(track({}), track({ primaryGenreName: "Rock" }))),
    false,
  );
  assert.equal(decide().reason, "noResult");
  assert.equal(decide(track({ trackTimeMillis: 210000 })).reason, "identity");
  const region = track({ primaryGenreName: "Brasileira" });
  assert.equal(decide(region).reason, "nonMusical");
  assert.equal(decide(track({ primaryGenreName: "Unknown Store Category" })).reason, "unmapped");
  assert.deepEqual(decide(track({}), region), { reason: "accepted", genre: "Pop" });
});
test("a missing local disc requires the exact year and a verified single-disc release", () => {
  const lookup = { ...song, artist: song.credit, trackNumber: 3, year: 2016 };
  const original = track({
    trackNumber: 3,
    discNumber: 1,
    discCount: 1,
    releaseDate: "2016-04-04T07:00:00Z",
  });
  const compilation = track({
    trackId: 12,
    collectionName: "Compilation",
    primaryGenreName: "Dance",
  });
  const search = (change: Record<string, unknown>) =>
    appleSearchTracks({ results: [{ ...original, ...change }, compilation] })!;
  assert.equal(healthAppleGenre(lookup, search({})), "Pop");
  for (const change of [
    { discCount: 2 },
    { discCount: null },
    { discNumber: null },
    { discNumber: 2 },
    { trackNumber: 4 },
    { releaseDate: "2022-04-04T07:00:00Z" },
    { releaseDate: null },
  ])
    assert.equal(healthAppleGenre(lookup, search(change)), null);
  for (const change of [
    { artistName: "Aurora Lane feat. Guest" },
    { trackName: "Night Drive (Remix)" },
  ])
    assert.equal(healthAppleGenre(lookup, search(change)), "Dance");
});
test("contradictory release evidence cannot break a tie", () => {
  const lookup = { ...song, artist: song.credit, trackNumber: 3, discNumber: 2, year: 2016 };
  const compilation = track({
    trackId: 12,
    collectionName: "Compilation",
    primaryGenreName: "Dance",
  });
  for (const change of [{ discCount: 1 }, { releaseDate: "2017-04-04T07:00:00Z" }]) {
    const original = track({ trackNumber: 3, discNumber: 2, ...change });
    assert.equal(
      healthAppleGenre(lookup, appleSearchTracks({ results: [original, compilation] })!),
      null,
    );
  }
});

describe("Apple search requests", () => {
  test("search the BR storefront's songs by title and credit, 25 results", () => {
    const url = new URL(appleSearchUrl({ title: "Night Drive", artist: "Aurora Lane" }));
    assert.equal(url.origin + url.pathname, "https://itunes.apple.com/search");
    assert.equal(url.searchParams.get("term"), "Night Drive Aurora Lane");
    assert.equal(url.searchParams.get("country"), "BR");
    assert.equal(url.searchParams.get("entity"), "song");
    assert.equal(url.searchParams.get("limit"), "25");
  });

  test("title and full credit first, then the title without a guest and the first artist", () => {
    assert.deepEqual(
      appleSearchQueries({
        ...song,
        title: "Night Drive (feat. Duda)",
        credit: "Aurora Lane, Duda",
      }),
      [
        { title: "Night Drive (feat. Duda)", artist: "Aurora Lane, Duda" },
        { title: "Night Drive", artist: "Aurora Lane" },
      ],
    );
    assert.deepEqual(appleSearchQueries(song), [{ title: "Night Drive", artist: "Aurora Lane" }]);
    assert.deepEqual(appleSearchQueries({ ...song, credit: "" }), []);
  });

  test("a 403 or 429 pauses the host at once", () => {
    assert.deepEqual([403, 429, 500, 404].map(genreHostRefusal), [true, true, false, false]);
    const paused = genreHostRefused(1_000);
    assert.ok(!genreHostOpen(paused, 1_000));
    assert.ok(genreHostOpen(paused, 1_000 + GENRE_HOST_PAUSE_MS));
  });

  test("stays under the rate the Apple terms state", () => {
    assert.ok(APPLE_SEARCH_REQUESTS_PER_MINUTE < 20);
    assert.ok(APPLE_SEARCH_REQUEST_GAP_MS * APPLE_SEARCH_REQUESTS_PER_MINUTE >= 60_000);
  });
});

describe("appleSearchTracks and appleStrictGenreNames", () => {
  test("reads song results and drops anything else", () => {
    const tracks = appleSearchTracks({
      resultCount: 3,
      results: [track({}), { wrapperType: "collection", collectionId: 2 }, track({ trackId: "x" })],
    });
    assert.deepEqual(tracks, [
      {
        trackId: 11,
        title: "Night Drive",
        credit: "Aurora Lane",
        album: "Neon Roads",
        durationMs: 201_000,
        genreName: "Pop",
      },
    ]);
    assert.equal(appleSearchTracks({ errorMessage: "bad" }), null);
  });

  test("only strict matches give their genre: another version or length gives none", () => {
    const tracks = appleSearchTracks({
      results: [
        track({ trackId: 1, primaryGenreName: "Rock" }),
        track({ trackId: 2, trackName: "Night Drive (Live)", primaryGenreName: "Jazz" }),
        track({ trackId: 3, trackTimeMillis: 260_000, primaryGenreName: "Blues" }),
        track({ trackId: 4, artistName: "Someone Else", primaryGenreName: "Metal" }),
        track({ trackId: 5, collectionName: "Hits", primaryGenreName: "Rock" }),
      ],
    })!;
    assert.deepEqual(appleStrictGenreNames(song, tracks), {
      trackIds: [1, 5],
      genreNames: ["Rock"],
      artist: null,
    });
  });

  test("the strict matches prove the artist's id, unless they name two", () => {
    const found = (...ids: number[]) =>
      appleStrictGenreNames(
        song,
        appleSearchTracks({
          results: ids.map((artistId, at) => track({ trackId: at + 1, artistId })),
        })!,
      ).artist?.id;
    assert.equal(found(40, 40), 40);
    assert.equal(found(40, 41), undefined);
  });

  test("an MC credit matches the catalogue's bare name", () => {
    const tracks = appleSearchTracks({
      results: [track({ artistName: "Faísca", primaryGenreName: "Funk" })],
    })!;
    assert.deepEqual(appleStrictGenreNames({ ...song, credit: "MC Faísca" }, tracks).genreNames, [
      "Funk",
    ]);
  });
});

describe("Apple claims", () => {
  test("a strict Apple match confirms its mapped genre alone", () => {
    const { decision } = classifyGenre({
      recording: song,
      answers: [apple({ genreNames: ["Eletrônica"] })],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.equal(decision.reason, "exactRecording");
    assert.deepEqual(decision.genres, ["Eletrônica"]);
    assert.deepEqual(
      decision.evidence.map((used) => [used.source, used.scope, used.version]),
      [["apple", "recording", APPLE_GENRE_SOURCE.version]],
    );
  });

  test("a dropped name, or no strict match, confirms nothing", () => {
    for (const finding of [{ genreNames: ["Brasileira"] }, { trackIds: [], genreNames: [] }])
      assert.equal(
        classifyGenre({ recording: song, answers: [apple(finding)] }).decision.outcome,
        "unknown",
      );
  });

  test("strict matches whose names fall in two families confirm nothing", () => {
    const { decision } = classifyGenre({
      recording: song,
      answers: [apple({ genreNames: ["Rock", "Jazz"] })],
    });
    assert.notEqual(decision.outcome, "confirmed");
    const sameFamily = classifyGenre({
      recording: song,
      answers: [apple({ genreNames: ["Rock", "Hard rock"] })],
    }).decision;
    assert.equal(sameFamily.outcome, "confirmed");
  });

  test("Apple plus Deezer on the same album counts once", () => {
    const appleClaims = genreClaimsOf(apple({ genreNames: ["Pop"] }), song);
    const deezerClaims = genreClaimsOf(deezer(["Pop"]), song);
    assert.deepEqual(
      [...new Set([...appleClaims, ...deezerClaims].map((claim) => claim.origin))],
      [deezerClaims[0]!.origin],
    );
    const { decision } = classifyGenre({
      recording: song,
      answers: [deezer(["Rock", "Pop"]), apple({ genreNames: ["Pop"] })],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.deepEqual(decision.genres, ["Pop"]);
  });

  test("Apple's Funk from an MC is a Brazilian funk hint; with a second signal, a genre", () => {
    const funk = ["Funk"];
    const hint = appleGenreClaims(funk, { artists: ["MC Faísca"] }, "apple/1");
    assert.deepEqual(
      hint.map((claim) => [claim.reliable === true, claim.genres]),
      [[false, [catalogueOf("en").discover.brazilianFunk]]],
    );
    const confirmed = appleGenreClaims(funk, { artists: ["MC Faísca"], artistLean: true }, "x");
    assert.deepEqual(
      confirmed.map((claim) => [claim.reliable === true, claim.genres]),
      [[true, [catalogueOf("en").discover.brazilianFunk]]],
    );
  });

  test("Apple is one of the sources asked", () => {
    assert.deepEqual(GENRE_SOURCES.slice(0, 3), [
      DEEZER_GENRE_SOURCE,
      WIKIDATA_GENRE_SOURCE,
      APPLE_GENRE_SOURCE,
    ]);
    assert.deepEqual(
      classifyGenre({ recording: song, answers: [deezer([])] }).ask[0],
      APPLE_GENRE_SOURCE,
    );
  });
});
