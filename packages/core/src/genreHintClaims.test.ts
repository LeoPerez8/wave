import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPLE_ARTIST_GENRE_SOURCE,
  APPLE_GENRE_SOURCE,
  DEEZER_GENRE_SOURCE,
  appleArtistCandidates,
  appleArtistSearchUrl,
  appleArtistSongTitles,
  appleArtistSongsUrl,
  catalogueOf,
  classifyGenre,
  derivedWorkKind,
  genreArtistOf,
  genreLibraryArtists,
  isUploaderCredit,
  pickAppleArtist,
  type AppleArtistGenreFinding,
  type DeezerGenreFinding,
  type GenreRecording,
  type GenreSourceAnswer,
  type KnownSong,
} from "./index.ts";

const BRAZILIAN_FUNK = catalogueOf("en").discover.brazilianFunk;

const song: GenreRecording = {
  title: "Night Drive",
  credit: "Aurora Lane",
  album: "Neon Roads",
  durationMs: 200_000,
};

const apple = (finding: Partial<AppleArtistGenreFinding>): GenreSourceAnswer => ({
  source: "apple-artist",
  version: APPLE_ARTIST_GENRE_SOURCE.version,
  checkedAt: 1,
  finding: { artistId: 9, genre: "Alternativo", titles: ["Night Drive"], ...finding },
});

const deezer = (finding: Partial<DeezerGenreFinding>): GenreSourceAnswer => ({
  source: "deezer",
  version: DEEZER_GENRE_SOURCE.version,
  checkedAt: 1,
  finding: { albumId: null, albumGenres: [], artistAlbumGenres: [], ...finding },
});

const deezerAlbum: GenreSourceAnswer = deezer({ albumId: 7, albumGenres: ["Rock"] });

describe("artist genre hints", () => {
  test("Apple's artist genre is a provisional artist claim, read as a Wave label", () => {
    const { decision } = classifyGenre({ recording: song, answers: [apple({})] });
    assert.equal(decision.outcome, "provisional");
    assert.equal(decision.reason, "artistOnly");
    assert.deepEqual(decision.genres, ["Alternativo"]);
    assert.deepEqual(
      decision.evidence.map((used) => [used.source, used.scope]),
      [["apple-artist", "artist"]],
    );
  });

  test("the majority genre of the Deezer artist's albums is a provisional artist claim", () => {
    const { decision } = classifyGenre({
      recording: song,
      answers: [
        deezer({
          artistAlbumGenres: [["Pop"], ["Pop", "Dance"], ["Jazz"]],
          artistTitles: ["Night Drive"],
        }),
      ],
    });
    assert.equal(decision.reason, "artistOnly");
    assert.deepEqual(decision.genres, ["Pop"]);
  });

  test("an artist claim never confirms, even with another source agreeing", () => {
    const { decision } = classifyGenre({
      recording: song,
      answers: [
        apple({ genre: "Rock" }),
        deezer({ artistAlbumGenres: [["Rock"]], artistTitles: ["Night Drive"] }),
      ],
    });
    assert.equal(decision.outcome, "provisional");
    assert.equal(decision.reason, "artistOnly");
  });

  test("a credit that is an uploader's or a channel's name gives no artist claim", () => {
    const uploads: GenreRecording[] = [
      { ...song, title: "Night Drive (Lyrics) - Aurora Lane", credit: "Pixel Fan" },
      { ...song, title: "Aurora Lane: Night Drive (Instrumental Cover)", credit: "Pixel Fan" },
      { ...song, credit: "Neon Mashups" },
      { ...song, credit: "Pixel Records" },
    ];
    for (const recording of uploads) {
      const { decision } = classifyGenre({
        recording,
        answers: [
          apple({ titles: [recording.title] }),
          deezer({ artistAlbumGenres: [["Pop"]], artistTitles: [recording.title] }),
        ],
      });
      assert.equal(decision.outcome, "unknown", recording.title);
    }
  });

  test("the artist's own credit, a dashed note or several artists aren't an uploader", () => {
    assert.equal(isUploaderCredit(song), false);
    assert.equal(
      isUploaderCredit({ title: "Aurora Lane - Night Drive", credit: "Aurora Lane" }),
      false,
    );
    assert.equal(
      isUploaderCredit({ title: "Night Drive - Ao Vivo", credit: "Aurora Lane" }),
      false,
    );
    assert.equal(
      isUploaderCredit({ title: "Night Drive (Lyrics) - Aurora Lane", credit: "Pixel Fan, Mira" }),
      false,
    );
    assert.equal(genreArtistOf(song), "Aurora Lane");
    assert.equal(genreArtistOf({ title: "Night Drive", credit: "Neon Mashups" }), null);
  });

  test("a homonym is rejected when its catalogue holds none of the listener's songs by that credit", () => {
    const homonym = classifyGenre({
      recording: song,
      answers: [apple({ titles: ["Something Else"] })],
      library: [{ title: "Glass City", credit: "Aurora Lane", genres: ["Pop"] }],
    });
    assert.equal(homonym.decision.outcome, "unknown");

    const same = classifyGenre({
      recording: song,
      answers: [apple({ titles: ["Glass City (Remastered)", "Something Else"] })],
      library: [{ title: "Glass City", credit: "Aurora Lane", genres: ["Pop"] }],
    });
    assert.equal(same.decision.reason, "artistOnly");

    const deezerHomonym = classifyGenre({
      recording: song,
      answers: [deezer({ artistAlbumGenres: [["Pop"]], artistTitles: ["Other Song"] })],
    });
    assert.equal(deezerHomonym.decision.outcome, "unknown");
  });

  test("a title in two scripts or with a bracketed name proves the artist by either name", () => {
    const outcome = (title: string, titles: string[]) =>
      classifyGenre({ recording: { ...song, title }, answers: [apple({ titles })] }).decision
        .outcome;
    assert.equal(outcome("달 노래 Moon Song", ["Moon Song"]), "provisional");
    assert.equal(outcome("Night Drive (Moon Song)", ["Moon Song"]), "provisional");
    // One word is too common to tell.
    assert.equal(outcome("달 노래 Moon", ["Moon"]), "unknown");
    assert.equal(outcome("Night Drive (Remix)", ["Remix"]), "unknown");
  });

  test("a Brazilian funk artist under an MC's or DJ's credit isn't taken for a homonym", () => {
    const decide = (credit: string, genre: string) =>
      classifyGenre({
        recording: { ...song, credit },
        answers: [apple({ genre, titles: ["Outra Faixa"] })],
      }).decision;
    assert.deepEqual(decide("MC Faísca", "Baile Funk").genres, ["Baile Funk"]);
    assert.deepEqual(decide("Faísca & Brasa, Fulano - Mc Brasa", "Baile Funk").genres, [
      "Baile Funk",
    ]);
    assert.equal(decide("Faísca", "Baile Funk").outcome, "unknown");
    assert.equal(decide("MC Faísca", "Rock").outcome, "unknown");
  });

  test("an MC the catalogues only call Brazilian is probably Brazilian funk", () => {
    const decide = (credit: string, genre: string) =>
      classifyGenre({
        recording: { ...song, credit },
        answers: [apple({ genre, titles: ["Outra Faixa"] })],
      }).decision;
    const mc = decide("Mc Faísca", "Brasileira");
    assert.equal(mc.outcome, "provisional");
    assert.deepEqual(mc.genres, [BRAZILIAN_FUNK]);
    assert.equal(decide("Faísca", "Brasileira").outcome, "unknown");
    assert.equal(decide("Mc Faísca", "Música do mundo").outcome, "unknown");
    // One of the artist's albums under "Soul & Funk" can be American funk.
    const american = classifyGenre({
      recording: { ...song, credit: "DJ Spark" },
      answers: [
        deezer({
          artistAlbumGenres: [["Electro"], ["Electro"], ["Soul & Funk"]],
          artistTitles: ["Other Song"],
        }),
      ],
    });
    assert.equal(american.decision.outcome, "unknown");
  });

  test("Apple's matches that disagree on the family leave its best one probable, after the artist's", () => {
    const split: GenreSourceAnswer = {
      source: "apple",
      version: APPLE_GENRE_SOURCE.version,
      checkedAt: 1,
      finding: { trackIds: [5, 6], genreNames: ["Hip-Hop/Rap", "Pop"] },
    };
    const alone = classifyGenre({ recording: song, answers: [split] });
    assert.equal(alone.decision.outcome, "provisional");
    assert.deepEqual(alone.decision.genres, ["Hip-Hop/Rap"]);
    // The artist on Apple still counts more, so it is still asked.
    assert.ok(alone.ask.includes(APPLE_ARTIST_GENRE_SOURCE));
    const { decision } = classifyGenre({ recording: song, answers: [split, apple({})] });
    assert.deepEqual(decision.genres, ["Alternativo"]);
  });

  test("Apple's artist genre comes before Deezer's album", () => {
    const { decision } = classifyGenre({ recording: song, answers: [deezerAlbum, apple({})] });
    assert.equal(decision.reason, "artistOnly");
    assert.deepEqual(decision.genres, ["Alternativo"]);
  });

  test("Apple's artist is asked only while nothing confirms the recording", () => {
    const sources = [DEEZER_GENRE_SOURCE, APPLE_GENRE_SOURCE, APPLE_ARTIST_GENRE_SOURCE];
    assert.deepEqual(classifyGenre({ recording: song, answers: [] }, sources).ask, sources);
    const provisional = classifyGenre({ recording: song, answers: [deezerAlbum] }, sources);
    assert.deepEqual(provisional.ask, [APPLE_GENRE_SOURCE, APPLE_ARTIST_GENRE_SOURCE]);
    const appleTrack: GenreSourceAnswer = {
      source: "apple",
      version: APPLE_GENRE_SOURCE.version,
      checkedAt: 1,
      finding: { trackIds: [5], genreNames: ["Rock"] },
    };
    const confirmed = classifyGenre(
      { recording: song, answers: [deezerAlbum, appleTrack] },
      sources,
    );
    assert.equal(confirmed.decision.outcome, "confirmed");
    assert.deepEqual(confirmed.ask, []);
  });
});

describe("the Library's Brazilian funk lean", () => {
  const recording: GenreRecording = { ...song, title: "Na Pista", credit: "Faísca" };
  const answers = [deezer({ albumId: 7, albumGenres: ["Soul & Funk"] })];

  test("without it, Soul & Funk from an artist with no other signal stays R&B", () => {
    const { decision } = classifyGenre({ recording, answers, library: [] });
    assert.notDeepEqual(decision.genres, [BRAZILIAN_FUNK]);
  });

  test("another of the artist's songs filed as Brazilian funk is a signal", () => {
    const library: KnownSong[] = [
      { title: "Baile Novo", credit: "Faísca", genres: ["Funk Carioca"] },
    ];
    const { decision } = classifyGenre({ recording, answers, library });
    assert.deepEqual(decision.genres, [BRAZILIAN_FUNK]);
  });

  test("the recording's own copy isn't another song", () => {
    const library: KnownSong[] = [
      { title: "Na Pista", credit: "Faísca", genres: ["Funk Carioca"] },
    ];
    const { decision } = classifyGenre({ recording, answers, library });
    assert.notDeepEqual(decision.genres, [BRAZILIAN_FUNK]);
  });
});

describe("derived works", () => {
  const original: KnownSong = {
    title: "Night Drive",
    credit: "Aurora Lane",
    genres: ["Synthwave"],
  };

  test("cover, karaoke, mashup, piano and instrumental are told from the title", () => {
    assert.equal(derivedWorkKind("Night Drive (Piano Cover)"), "piano");
    assert.equal(derivedWorkKind("Aurora Lane - Night Drive [KARAOKE]"), "karaoke");
    assert.equal(derivedWorkKind("Night Drive x Glass City (Mash-Up)"), "mashup");
    assert.equal(derivedWorkKind("Night Drive (Official Instrumental)"), "instrumental");
    assert.equal(derivedWorkKind("Night Drive (Acoustic Cover)"), "cover");
    assert.equal(derivedWorkKind("Night Drive"), null);
  });

  test("a derived work naming a known song and its artist takes its genre, provisionally", () => {
    const titles = [
      "Night Drive (Official Instrumental) - Aurora Lane",
      "aurora lane - Night Drive (Karaoke)",
      "Night Drive | Aurora | Lane [PIANO]",
      "Aurora Lane: Night Drive (Instrumental Cover)",
    ];
    for (const title of titles) {
      const { decision } = classifyGenre({
        recording: { ...song, title, credit: "Pixel Fan" },
        answers: [],
        library: [original, { title: "Glass City", credit: "Aurora Lane", genres: ["Rock"] }],
      });
      assert.equal(decision.outcome, "provisional", title);
      assert.deepEqual(decision.genres, ["Synthwave"], title);
      assert.deepEqual(
        decision.evidence.map((used) => used.origin),
        ["original-song"],
      );
    }
  });

  test("a mashup takes the genres of each known song it names", () => {
    const { decision } = classifyGenre({
      recording: {
        ...song,
        title: "Night Drive x Glass City - Aurora Lane (Mashup)",
        credit: "Pixel Fan",
      },
      answers: [],
      library: [original, { title: "Glass City", credit: "Aurora Lane", genres: ["Rock"] }],
    });
    assert.equal(decision.outcome, "provisional");
    assert.deepEqual(decision.genres, ["Synthwave", "Rock"]);
  });

  test("no claim without the artist named, from a song that isn't derived, or a song unknown", () => {
    const cases: GenreRecording[] = [
      { ...song, title: "Night Drive (Piano Cover)", credit: "Pixel Fan" },
      { ...song, title: "Night Drive - Aurora Lane", credit: "Pixel Fan" },
      { ...song, title: "Glass City (Karaoke) - Aurora Lane", credit: "Pixel Fan" },
    ];
    for (const recording of cases) {
      const { decision } = classifyGenre({ recording, answers: [], library: [original] });
      assert.equal(decision.outcome, "unknown", recording.title);
    }
  });

  test("the song a derived title names comes before Deezer's album, and after a confirmation", () => {
    const recording = {
      ...song,
      title: "Night Drive (Karaoke) - Aurora Lane",
      credit: "Pixel Fan",
    };
    const album = classifyGenre({ recording, answers: [deezerAlbum], library: [original] });
    assert.deepEqual(album.decision.genres, ["Synthwave"]);
    assert.equal(album.decision.outcome, "provisional");
    const label = { label: "Jazz", others: ["Jazz", "Jazz"] };
    const confirmed = classifyGenre({ recording, answers: [], library: [original], lastFm: label });
    assert.deepEqual(confirmed.decision.genres, ["Jazz"]);
  });

  test("the Library artists a derived title names are the ones to read songs for", () => {
    assert.deepEqual(
      genreLibraryArtists({ title: "Night Drive (Karaoke) - Aurora Lane", credit: "Pixel Fan" }, [
        "Aurora Lane",
        "Glass",
        "Lane",
      ]),
      ["Pixel Fan", "Aurora Lane", "Lane"],
    );
    assert.deepEqual(genreLibraryArtists(song, ["Glass City"]), ["Aurora Lane"]);
  });
});

describe("Apple's artist lookup", () => {
  test("asks for the artist on the Brazilian storefront, then for their songs", () => {
    const search = new URL(appleArtistSearchUrl("Aurora Lane"));
    assert.equal(search.host, "itunes.apple.com");
    assert.equal(search.searchParams.get("term"), "Aurora Lane");
    assert.equal(search.searchParams.get("entity"), "musicArtist");
    assert.equal(search.searchParams.get("country"), "BR");
    const songs = new URL(appleArtistSongsUrl(9));
    assert.equal(songs.searchParams.get("id"), "9");
    assert.equal(songs.searchParams.get("entity"), "song");
  });

  test("picks the artist of that name and reads their songs' titles", () => {
    const found = pickAppleArtist(
      appleArtistCandidates({
        results: [
          {
            wrapperType: "artist",
            artistName: "Aurora Lane Tribute",
            artistId: 1,
            primaryGenreName: "Pop",
          },
          {
            wrapperType: "artist",
            artistName: "aurora lane",
            artistId: 2,
            primaryGenreName: "Rock",
          },
        ],
      })!,
      "Aurora Lane",
    );
    assert.deepEqual(found, { name: "aurora lane", artistId: 2, genre: "Rock" });
    assert.equal(pickAppleArtist(appleArtistCandidates({ results: [] })!, "Aurora Lane"), null);
    assert.equal(appleArtistCandidates({ error: "rate" }), null);
    assert.deepEqual(
      appleArtistSongTitles({
        results: [
          { wrapperType: "artist", artistName: "Aurora Lane" },
          { wrapperType: "track", kind: "song", trackName: "Night Drive" },
          { wrapperType: "track", kind: "song", trackName: "Glass City" },
        ],
      }),
      ["Night Drive", "Glass City"],
    );
    assert.equal(appleArtistSongTitles("nope"), null);
  });
});
