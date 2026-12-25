import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  deezerAlbum,
  deezerAlbumGenreClaim,
  deezerAlbumTracks,
  deezerAlbumTracksUrl,
  deezerTags,
  deezerAlbumUrl,
  deezerArtistAlbumsUrl,
  deezerArtistTopUrl,
  deezerTrackCandidates,
  deezerTrackSearchUrl,
  describeTagLookups,
  canFixSong,
  deezerFollowUps,
  fixLookups,
  lookupsUnreachable,
  unreachableServices,
  fixServices,
  missingTags,
  lrclibCandidates,
  lrclibSearchUrl,
  pickFoundLyrics,
  pickDeezerRecording,
  pickDeezerTrack,
  pickDeezerVideoAlbum,
  settledTags,
  videoAlbumNotFound,
  videoAlbumsLine,
  songLookup,
  songTagOutcome,
  songsToFix,
  resumeFixSongs,
  tagLookupsToast,
} from "./index.ts";
import type {
  ExplicitFlag,
  GenreCandidate,
  LyricsCandidate,
  SongTagOutcome,
  TagWriteReport,
} from "./index.ts";

const song = {
  title: "Karma Police",
  artist: "Radiohead",
  album: "OK Computer",
  durationMs: 264_000,
};

describe("songLookup", () => {
  test("is what is sent: title, artist, album and duration, tidied", () => {
    assert.deepEqual(
      songLookup({ ...song, title: "  Karma   Police ", artist: "Radiohead " }),
      song,
    );
  });

  test("is null without an artist to tell the song apart (never looked up)", () => {
    assert.equal(songLookup({ ...song, artist: "Unknown Artist" }), null);
    assert.equal(songLookup({ ...song, artist: "Various Artists" }), null);
    assert.equal(songLookup({ ...song, title: " " }), null);
  });

  test("leaves out an unknown album", () => {
    assert.deepEqual(songLookup({ ...song, album: "Unknown Album" }), { ...song, album: null });
  });
});

describe("lrclibSearchUrl", () => {
  test("searches LRCLIB by title and artist", () => {
    assert.equal(
      lrclibSearchUrl({ ...song, artist: "Simon & Garfunkel" }),
      "https://lrclib.net/api/search?track_name=Karma%20Police&artist_name=Simon%20%26%20Garfunkel",
    );
  });
});

describe("lrclibCandidates", () => {
  test("reads the songs of a search response", () => {
    assert.deepEqual(
      lrclibCandidates([
        {
          id: 1,
          trackName: "Karma Police",
          artistName: "Radiohead",
          albumName: "OK Computer",
          duration: 264.0,
          instrumental: false,
          plainLyrics: "Karma police",
          syncedLyrics: "[00:26.78]Karma police",
        },
        { id: 2, trackName: "No artist" },
        {
          trackName: "Airbag",
          artistName: "Radiohead",
          albumName: null,
          duration: null,
          instrumental: true,
          plainLyrics: null,
          syncedLyrics: null,
        },
      ]),
      [
        {
          title: "Karma Police",
          artist: "Radiohead",
          album: "OK Computer",
          durationMs: 264_000,
          instrumental: false,
          plain: "Karma police",
          synced: "[00:26.78]Karma police",
        },
        {
          title: "Airbag",
          artist: "Radiohead",
          album: null,
          durationMs: 0,
          instrumental: true,
          plain: null,
          synced: null,
        },
      ],
    );
  });

  test("is null for a response that isn't a search result (a failed lookup)", () => {
    assert.equal(lrclibCandidates({ code: 429, message: "Too many requests" }), null);
    assert.equal(lrclibCandidates(null), null);
  });
});

const candidate = (overrides: Partial<LyricsCandidate> = {}): LyricsCandidate => ({
  title: "Karma Police",
  artist: "Radiohead",
  album: "OK Computer",
  durationMs: 264_000,
  instrumental: false,
  plain: "Karma police\nArrest this man",
  synced: "[00:26.78]Karma police\n[00:31.00]Arrest this man",
  ...overrides,
});

describe("pickFoundLyrics", () => {
  test("takes the synced lyrics of the matching song", () => {
    assert.deepEqual(pickFoundLyrics(song, [candidate()]), {
      synced: true,
      text: "[00:26.78]Karma police\n[00:31.00]Arrest this man",
    });
  });

  test("prefers synced lyrics, and takes plain ones when that's all there is", () => {
    const plainOnly = candidate({ synced: null, album: "OK Computer" });
    const synced = candidate({ album: "Best Of", synced: "[00:01.00]Synced" });
    assert.deepEqual(pickFoundLyrics(song, [plainOnly, synced]), {
      synced: true,
      text: "[00:01.00]Synced",
    });
    assert.deepEqual(pickFoundLyrics(song, [plainOnly]), {
      synced: false,
      text: "Karma police\nArrest this man",
    });
  });

  test("of equally good matches, takes the one from the song's album, then the closest length", () => {
    const otherAlbum = candidate({ album: "Live", synced: "[00:01.00]Live" });
    const sameAlbum = candidate({ album: "ok computer", synced: "[00:01.00]Album" });
    assert.equal(pickFoundLyrics(song, [otherAlbum, sameAlbum])?.text, "[00:01.00]Album");
    const off = candidate({ album: "A", durationMs: 265_500, synced: "[00:01.00]Off" });
    const close = candidate({ album: "B", durationMs: 264_400, synced: "[00:01.00]Close" });
    assert.equal(pickFoundLyrics(song, [off, close])?.text, "[00:01.00]Close");
  });

  test("only counts songs whose title and artist match, ignoring case, accents and punctuation", () => {
    assert.equal(pickFoundLyrics(song, [candidate({ title: "Karma Police Dub" })]), null);
    assert.equal(pickFoundLyrics(song, [candidate({ artist: "Radiohead Tribute" })]), null);
    assert.notEqual(
      pickFoundLyrics(song, [candidate({ title: "karma police!", artist: "RADIOHEAD" })]),
      null,
    );
    const accented = { ...song, title: "Hoppípolla", artist: "Sigur Rós" };
    assert.notEqual(
      pickFoundLyrics(accented, [candidate({ title: "Hoppipolla", artist: "Sigur Ros" })]),
      null,
    );
  });

  test("ignores featured artists and version notes in brackets", () => {
    const featuring = { ...song, title: "Song (feat. Guest)", artist: "Main feat. Guest" };
    assert.notEqual(
      pickFoundLyrics(featuring, [candidate({ title: "Song", artist: "Main" })]),
      null,
    );
    const remaster = { ...song, title: "Karma Police - Remastered 2017" };
    assert.notEqual(pickFoundLyrics(remaster, [candidate()]), null);
    assert.notEqual(
      pickFoundLyrics(song, [candidate({ title: "Karma Police [Remastered]" })]),
      null,
    );
  });

  test("only counts songs within 2 seconds of the song's length, when both are known", () => {
    assert.equal(pickFoundLyrics(song, [candidate({ durationMs: 267_000 })]), null);
    assert.notEqual(pickFoundLyrics(song, [candidate({ durationMs: 262_000 })]), null);
    assert.notEqual(pickFoundLyrics(song, [candidate({ durationMs: 0 })]), null);
    assert.notEqual(
      pickFoundLyrics({ ...song, durationMs: 0 }, [candidate({ durationMs: 1 })]),
      null,
    );
  });

  test("is null for instrumentals and songs without lyrics", () => {
    assert.equal(pickFoundLyrics(song, [candidate({ instrumental: true })]), null);
    assert.equal(pickFoundLyrics(song, [candidate({ plain: " ", synced: "" })]), null);
    assert.equal(pickFoundLyrics(song, []), null);
  });
});

describe("deezerTrackSearchUrl", () => {
  test("searches Deezer's tracks by artist and title", () => {
    assert.equal(
      deezerTrackSearchUrl(song),
      "https://api.deezer.com/search/track?q=Radiohead%20Karma%20Police&limit=25",
    );
  });
});

describe("deezerTrackCandidates", () => {
  test("reads the tracks of a search response, with their album", () => {
    assert.deepEqual(
      deezerTrackCandidates({
        data: [
          {
            id: 138539981,
            title: "Karma Police",
            duration: 264,
            explicit_lyrics: false,
            artist: { id: 399, name: "Radiohead" },
            album: { id: 14879699, title: "OK Computer" },
          },
          { id: 2, title: "No album", artist: { name: "Radiohead" } },
          {
            id: 3,
            title: "Airbag",
            duration: 284,
            artist: { name: "Radiohead" },
            album: {
              id: 14879699,
              title: "OK Computer",
              cover_big: "https://cdn-images.dzcdn.net/images/cover/abc/500x500.jpg",
              cover_xl: "https://cdn-images.dzcdn.net/images/cover/abc/1000x1000.jpg",
            },
          },
        ],
        total: 2,
      }),
      [
        {
          trackId: 138539981,
          title: "Karma Police",
          artist: "Radiohead",
          artistId: 399,
          album: "OK Computer",
          albumId: 14879699,
          durationMs: 264_000,
          explicit: "clean",
        },
        {
          trackId: 3,
          title: "Airbag",
          artist: "Radiohead",
          album: "OK Computer",
          albumId: 14879699,
          durationMs: 284_000,
          explicit: "unknown",
          coverUrl: "https://cdn-images.dzcdn.net/images/cover/abc/1000x1000.jpg",
        },
      ],
    );
  });

  test("reads Deezer's explicit flag: explicit, clean, or unknown when it doesn't say", () => {
    const flag = (explicit_lyrics?: unknown) =>
      deezerTrackCandidates({
        data: [
          {
            id: 1,
            title: "Song",
            artist: { name: "Artist" },
            album: { id: 2, title: "Album" },
            ...(explicit_lyrics === undefined ? {} : { explicit_lyrics }),
          },
        ],
      })?.[0]?.explicit;
    assert.equal(flag(true), "explicit");
    assert.equal(flag(false), "clean");
    assert.equal(flag(), "unknown");
    assert.equal(flag("yes"), "unknown");
  });

  test("is null for a response that isn't a search result", () => {
    assert.equal(deezerTrackCandidates({ error: { type: "Exception", code: 4 } }), null);
  });
});

const track = (overrides: Partial<GenreCandidate> = {}): GenreCandidate => ({
  trackId: 100,
  title: "Karma Police",
  artist: "Radiohead",
  album: "OK Computer",
  albumId: 1,
  durationMs: 264_000,
  explicit: "clean",
  ...overrides,
});

describe("pickDeezerTrack", () => {
  test("matches a song credited to several artists by its primary artist", () => {
    const clipse = {
      title: "Ace Trumpets",
      artist: "Clipse, Pusha T & Malice",
      album: "Let God Sort Em Out",
      durationMs: 154_000,
    };
    const candidates: GenreCandidate[] = [
      {
        trackId: 1,
        title: "Ace Trumpets",
        artist: "Clipse",
        album: "Let God Sort Em Out",
        albumId: 2,
        durationMs: 154_000,
        explicit: "explicit",
      },
    ];
    assert.equal(pickDeezerTrack(clipse, candidates)?.trackId, 1);
    assert.equal(pickDeezerTrack({ ...clipse, artist: "Pusha T" }, candidates), null);
  });

  test("a primary-artist match needs the song's length, since some band names split apart", () => {
    const america = { title: "America", artist: "Simon & Garfunkel", album: null, durationMs: 0 };
    const bySimon: GenreCandidate[] = [
      {
        trackId: 1,
        title: "America",
        artist: "Simon",
        album: "Other",
        albumId: 2,
        durationMs: 200_000,
        explicit: "clean",
      },
    ];
    assert.equal(pickDeezerTrack(america, bySimon), null);
    assert.equal(pickDeezerTrack({ ...america, durationMs: 215_000 }, bySimon), null);
    assert.equal(pickDeezerTrack({ ...america, durationMs: 201_000 }, bySimon)?.trackId, 1);
  });

  test("is the track that is the song, with its album", () => {
    assert.deepEqual(
      pickDeezerTrack(song, [track({ title: "Airbag", trackId: 7, albumId: 9 }), track()]),
      { trackId: 100, albumId: 1, onSongsAlbum: true, explicit: "clean" },
    );
  });

  test("carries the explicit flag of the track it picks", () => {
    assert.equal(pickDeezerTrack(song, [track({ explicit: "explicit" })])?.explicit, "explicit");
    assert.equal(pickDeezerTrack(song, [track({ explicit: "unknown" })])?.explicit, "unknown");
  });

  test("prefers the song's own album, then the closest length", () => {
    const live = track({ album: "Live at Glastonbury", albumId: 2, durationMs: 264_000 });
    const studio = track({ album: "OK Computer (Remastered)", albumId: 3, durationMs: 270_000 });
    assert.equal(pickDeezerTrack(song, [live, studio])?.albumId, 3);
    const far = track({ album: "Best Of", albumId: 4, durationMs: 300_000 });
    const near = track({ album: "Hits", albumId: 5, durationMs: 265_000 });
    assert.equal(pickDeezerTrack(song, [far, near])?.albumId, 5);
  });

  test("says when the track is only found on another album", () => {
    const hits = track({ album: "Hits", albumId: 5 });
    assert.equal(pickDeezerTrack(song, [hits])?.onSongsAlbum, false);
    assert.equal(pickDeezerTrack({ ...song, album: null }, [track()])?.onSongsAlbum, false);
  });

  test("is null without a track whose title and artist match", () => {
    assert.equal(pickDeezerTrack(song, [track({ artist: "Someone Else" })]), null);
    assert.equal(pickDeezerTrack(song, []), null);
  });
});

describe("pickDeezerRecording", () => {
  test("prefers the song's own album, then the whole credit, then the closest length", () => {
    const hits = track({ album: "Hits", albumId: 2, durationMs: 264_000 });
    const studio = track({ album: "OK Computer (Remastered)", albumId: 3, durationMs: 266_000 });
    assert.equal(pickDeezerRecording(song, [hits, studio])?.albumId, 3);
    const far = track({ album: "Best Of", albumId: 4, durationMs: 266_500 });
    const near = track({ album: "Hits", albumId: 5, durationMs: 265_000 });
    assert.equal(pickDeezerRecording(song, [far, near])?.albumId, 5);
    const duo = { ...song, artist: "Radiohead & Guest", album: null };
    const primary = track({ albumId: 6, durationMs: 264_000 });
    const whole = track({ artist: "Guest, Radiohead", albumId: 7, durationMs: 266_000 });
    assert.equal(pickDeezerRecording(duo, [primary, whole])?.albumId, 7);
  });

  test("matches an MC's song to the catalogue's name, and credits in another order", () => {
    const funk = { title: "Noite de Vidro", artist: "MC Aurora", album: null, durationMs: 180_000 };
    const byName = track({ title: "Noite de Vidro", artist: "Aurora", durationMs: 181_000 });
    assert.equal(pickDeezerRecording(funk, [byName])?.trackId, 100);
    const reordered = { ...funk, artist: "Boreal x MC Aurora" };
    assert.equal(pickDeezerRecording(reordered, [byName])?.trackId, 100);
  });

  test("never matches a live, remix or sped-up version to the studio recording", () => {
    for (const title of ["Karma Police (Live)", "Karma Police (Remix)", "Karma Police (Sped Up)"]) {
      assert.equal(pickDeezerRecording(song, [track({ title })]), null, title);
      assert.equal(pickDeezerRecording({ ...song, title }, [track()]), null, title);
    }
    assert.equal(pickDeezerRecording(song, [track({ album: "Live at Glastonbury" })]), null);
  });

  test("a 4 s difference rejects even a full-credit match", () => {
    assert.equal(pickDeezerRecording(song, [track({ durationMs: 268_000 })]), null);
    assert.equal(pickDeezerRecording(song, [track({ durationMs: 267_000 })])?.trackId, 100);
    assert.equal(pickDeezerRecording({ ...song, durationMs: 0 }, [track()]), null);
  });

  test("is the track that is the song, with its album", () => {
    assert.deepEqual(pickDeezerRecording(song, [track({ title: "Airbag", trackId: 7 }), track()]), {
      trackId: 100,
      albumId: 1,
      onSongsAlbum: true,
      explicit: "clean",
    });
  });
});

describe("deezerAlbum", () => {
  test("is the album's genres and the year it came out", () => {
    assert.deepEqual(
      deezerAlbum({
        id: 1,
        genre_id: 152,
        genres: {
          data: [
            { id: 152, name: "Rock" },
            { id: 85, name: "Alternative" },
          ],
        },
        release_date: "1997-05-21",
      }),
      { genres: ["Rock", "Alternative"], year: 1997 },
    );
    assert.equal(deezerAlbumUrl(14879699), "https://api.deezer.com/album/14879699");
  });

  test("names an artist's albums and top songs on Deezer, at most [limit] of each", () => {
    assert.equal(deezerArtistAlbumsUrl(27, 3), "https://api.deezer.com/artist/27/albums?limit=3");
    assert.equal(deezerArtistTopUrl(27, 100), "https://api.deezer.com/artist/27/top?limit=100");
  });

  test("finds no genre for an album without one", () => {
    assert.deepEqual(
      deezerAlbum({ id: 1, genre_id: -1, genres: { data: [] }, release_date: "2001-03-07" }),
      { genres: [], year: 2001 },
    );
  });

  test("finds no year without a release date, or with a malformed one", () => {
    const album = { id: 1, genres: { data: [{ id: 152, name: "Rock" }] } };
    for (const release_date of [undefined, null, "", "0000-00-00", "soon", 1997, "97-05-21"])
      assert.deepEqual(deezerAlbum({ ...album, release_date }), {
        genres: ["Rock"],
        year: null,
      });
  });

  test("is null for a response that isn't an album (a failed lookup)", () => {
    assert.equal(deezerAlbum({ error: { type: "DataException", code: 800 } }), null);
  });

  test("keeps every genre as a claim about the album edition, not the recording", () => {
    const album = deezerAlbum({
      id: 7,
      genres: { data: [{ name: "Pop" }, { name: " Dance " }, { name: "Pop" }, { name: "" }] },
    });
    assert.deepEqual(album?.genres, ["Pop", "Dance"]);
    const claim = deezerAlbumGenreClaim(7, album!, "1");
    assert.equal(claim?.scope, "albumEdition");
    assert.equal(claim?.edition, "deezer:7");
    assert.deepEqual(claim?.genres, ["Pop", "Dance"]);
    assert.equal(deezerAlbumGenreClaim(7, { genres: [] }, "1"), null);
  });
});

describe("deezerAlbumTracks", () => {
  test("reads each track's number and disc on the album", () => {
    assert.equal(
      deezerAlbumTracksUrl(14879699),
      "https://api.deezer.com/album/14879699/tracks?limit=500",
    );
    assert.deepEqual(
      deezerAlbumTracks({
        data: [
          { id: 11, title: "Airbag", track_position: 1, disk_number: 1 },
          { id: 16, title: "Karma Police", track_position: 6, disk_number: 1 },
          { id: 99, title: "No place" },
          { id: 98, title: "Bad place", track_position: 0, disk_number: 1 },
        ],
        total: 4,
      }),
      [
        { trackId: 11, trackNumber: 1, discNumber: 1 },
        { trackId: 16, trackNumber: 6, discNumber: 1 },
      ],
    );
  });

  test("leaves the disc out when Deezer doesn't give one", () => {
    assert.deepEqual(deezerAlbumTracks({ data: [{ id: 11, track_position: 3 }] }), [
      { trackId: 11, trackNumber: 3, discNumber: null },
    ]);
  });

  test("is null for a response that isn't a tracklist (a failed lookup)", () => {
    assert.equal(deezerAlbumTracks({ error: { type: "DataException", code: 800 } }), null);
  });
});

describe("deezerTags", () => {
  const match = { trackId: 16, albumId: 1, onSongsAlbum: true, explicit: "clean" } as const;
  const album = { genres: ["Alternative", "Rock"], year: 1997 };
  const tracklist = [
    { trackId: 11, trackNumber: 1, discNumber: 1 },
    { trackId: 16, trackNumber: 6, discNumber: 1 },
  ];

  test("is the album's year and the track's number on it", () => {
    assert.deepEqual(deezerTags(match, album, tracklist), {
      trackNumber: 6,
      discNumber: null,
      year: 1997,
      explicit: "clean",
    });
  });

  test("gives the disc only for an album on more than one disc", () => {
    const twoDiscs = [...tracklist, { trackId: 21, trackNumber: 1, discNumber: 2 }];
    assert.equal(deezerTags(match, album, twoDiscs).discNumber, 1);
    assert.equal(deezerTags({ ...match, trackId: 21 }, album, twoDiscs).discNumber, 2);
    assert.equal(deezerTags({ ...match, trackId: 21 }, album, twoDiscs).trackNumber, 1);
  });

  test("has no track number without the tracklist, or when the track isn't on it", () => {
    assert.deepEqual(deezerTags(match, album, null), {
      trackNumber: null,
      discNumber: null,
      year: 1997,
      explicit: "clean",
    });
    assert.equal(deezerTags({ ...match, trackId: 404 }, album, tracklist).trackNumber, null);
  });

  test("has no year when the album wasn't fetched (the song has one)", () => {
    assert.deepEqual(deezerTags(match, null, tracklist), {
      trackNumber: 6,
      discNumber: null,
      year: null,
      explicit: "clean",
    });
  });

  test("takes only the explicit flag from another album than the song's", () => {
    const elsewhere = { ...match, onSongsAlbum: false, explicit: "explicit" } as const;
    assert.deepEqual(deezerTags(elsewhere, album, tracklist), {
      trackNumber: null,
      discNumber: null,
      year: null,
      explicit: "explicit",
    });
  });

  test("gives the cover of the song's own album only", () => {
    const coverUrl = "https://cdn-images.dzcdn.net/images/cover/abc/1000x1000.jpg";
    assert.equal(deezerTags({ ...match, coverUrl }, null, null).coverUrl, coverUrl);
    assert.equal(
      deezerTags({ ...match, coverUrl, onSongsAlbum: false }, null, null).coverUrl,
      undefined,
    );
  });

  test("gives the match's explicit flag with nothing else fetched", () => {
    assert.equal(deezerTags({ ...match, explicit: "explicit" }, null, null).explicit, "explicit");
    assert.equal(deezerTags({ ...match, explicit: "unknown" }, null, null).explicit, "unknown");
  });
});

/** A lookup that found nothing at all. */
const nothingFound = {
  lyrics: null,
  genre: null,
  trackNumber: null,
  discNumber: null,
  year: null,
  explicit: "unknown",
} as const;

const report = (written: Partial<TagWriteReport> = {}): TagWriteReport => ({
  lyrics: "none",
  genre: "none",
  trackNumber: "none",
  year: "none",
  explicit: "none",
  ...written,
});
const updated = (
  lyrics: TagWriteReport["lyrics"] = "tags",
  genre: TagWriteReport["genre"] = "tags",
  place: Partial<TagWriteReport> = {},
): SongTagOutcome => ({ kind: "updated", written: report({ lyrics, genre, ...place }) });
const notFound: SongTagOutcome = { kind: "notFound" };
const offline: SongTagOutcome = { kind: "failed", reason: "lookup" };
const unwritable: SongTagOutcome = { kind: "failed", reason: "write" };

describe("songTagOutcome", () => {
  const lyrics = { synced: true, text: "[00:01.00]A" };
  const place = { trackNumber: 3, discNumber: null, year: 1997 };

  test("is not found when nothing was found, so the file is left alone", () => {
    assert.deepEqual(songTagOutcome(nothingFound, null), notFound);
    assert.deepEqual(songTagOutcome(nothingFound, report()), notFound);
  });

  test("is updated with what was written", () => {
    assert.deepEqual(
      songTagOutcome({ ...nothingFound, lyrics }, report({ lyrics: "sidecar" })),
      updated("sidecar", "none"),
    );
  });

  test("is updated when the track number and year were the only things written", () => {
    const written = report({ trackNumber: "tags", year: "tags" });
    assert.deepEqual(songTagOutcome({ ...nothingFound, ...place }, written), {
      kind: "updated",
      written,
    });
    assert.deepEqual(
      songTagOutcome({ ...nothingFound, year: 1997 }, report({ year: "tags" })).kind,
      "updated",
    );
  });

  test("is updated when the explicit flag was the only thing written", () => {
    const written = report({ explicit: "tags" });
    assert.deepEqual(songTagOutcome({ ...nothingFound, explicit: "clean" }, written), {
      kind: "updated",
      written,
    });
  });

  test("is updated when the cover was the only thing written", () => {
    const written = report({ cover: "tags" });
    assert.deepEqual(songTagOutcome({ ...nothingFound, coverUrl: "https://c/x.jpg" }, written), {
      kind: "updated",
      written,
    });
    assert.deepEqual(describeTagLookups([result("Ace Trumpets", { kind: "updated", written })]), {
      title: "Song fixed",
      message: "Filled in the cover of “Ace Trumpets”.",
    });
  });

  test("an explicit flag the format can't take isn't a failure on its own", () => {
    const found = { ...nothingFound, explicit: "explicit" } as const;
    assert.deepEqual(songTagOutcome(found, report({ explicit: "notWritten" })), notFound);
  });

  test("a track number and year the format can't take aren't a failure on their own", () => {
    const opus = { trackNumber: "notWritten", year: "notWritten" } as const;
    assert.deepEqual(
      songTagOutcome({ ...nothingFound, lyrics, ...place }, report({ lyrics: "sidecar", ...opus })),
      updated("sidecar", "none", opus),
    );
    assert.deepEqual(songTagOutcome({ ...nothingFound, ...place }, report(opus)), notFound);
  });

  test("fails when no lyrics were found and the format can't take the genre", () => {
    assert.deepEqual(
      songTagOutcome(
        { ...nothingFound, genre: "Rock", year: 1997 },
        report({ genre: "notWritten", year: "notWritten" }),
      ),
      { kind: "failed", reason: "format" },
    );
    assert.deepEqual(describeTagLookups([result("Airbag", { kind: "failed", reason: "format" })]), {
      title: "Couldn't update “Airbag”",
      message:
        "No lyrics were found, and Wave can't write tags to this file's format. It wasn't changed.",
    });
  });
});

describe("settledTags", () => {
  const lyrics = { synced: false, text: "Karma police, arrest this man" };
  const deezer = {
    trackNumber: 6,
    discNumber: null,
    year: 1997,
    explicit: "clean",
  } as const;
  const failedLookup = { ok: false } as const;

  test("is what LRCLIB and Deezer found together", () => {
    assert.deepEqual(settledTags({ ok: true, value: lyrics }, { ok: true, value: deezer }), {
      lyrics,
      ...deezer,
      genre: null,
      deezerAnswered: true,
    });
  });

  test("keeps what one service found when the other couldn't be reached", () => {
    assert.deepEqual(settledTags({ ok: true, value: lyrics }, failedLookup), {
      ...nothingFound,
      lyrics,
      deezerAnswered: false,
    });
    assert.deepEqual(settledTags(failedLookup, { ok: true, value: deezer }), {
      lyrics: null,
      ...deezer,
      genre: null,
      deezerAnswered: true,
    });
  });

  test("one service answering is not a failed lookup, even with nothing found", () => {
    assert.deepEqual(settledTags(failedLookup, { ok: true, value: null }), {
      ...nothingFound,
      deezerAnswered: true,
    });
  });

  test("is a failed lookup (null) only when neither service could be reached", () => {
    assert.equal(settledTags(failedLookup, failedLookup), null);
  });

  test("a service that wasn't asked (null) found nothing, and didn't answer either", () => {
    assert.deepEqual(settledTags(null, { ok: true, value: deezer }), {
      lyrics: null,
      ...deezer,
      genre: null,
      deezerAnswered: true,
    });
    assert.deepEqual(settledTags({ ok: true, value: lyrics }, null), {
      ...nothingFound,
      lyrics,
      deezerAnswered: false,
    });
    assert.equal(settledTags(null, failedLookup), null);
    assert.equal(settledTags(failedLookup, null), null);
  });

  test("a confirmed genre is kept whatever the services said", () => {
    const folk = { ok: true, value: "Folk" } as const;
    assert.deepEqual(settledTags(failedLookup, failedLookup, folk), {
      ...nothingFound,
      genre: "Folk",
      deezerAnswered: false,
    });
    assert.equal(settledTags(null, null, folk)?.genre, "Folk");
  });

  test("a song lacking only its genre fails when the genre's sources didn't answer", () => {
    assert.equal(settledTags(null, null, failedLookup), null);
    assert.deepEqual(settledTags(null, null, { ok: true, value: null }), {
      ...nothingFound,
      deezerAnswered: false,
    });
  });

  test("a song without a genre fails when no service asked about the rest answered", () => {
    // "None" may be an answer kept from before, so it says nothing about the network.
    assert.equal(settledTags(failedLookup, null, { ok: true, value: null }), null);
    assert.equal(settledTags(failedLookup, failedLookup, failedLookup), null);
    assert.equal(settledTags({ ok: true, value: lyrics }, null, failedLookup)?.genre, null);
  });
});

describe("lookupsUnreachable", () => {
  test("is true after three lookups in a row couldn't reach the services", () => {
    assert.equal(lookupsUnreachable([updated(), offline, offline]), false);
    assert.equal(lookupsUnreachable([updated(), offline, offline, offline]), true);
    assert.equal(lookupsUnreachable([offline, offline, notFound]), false);
  });

  test("doesn't count files that couldn't be written: the services answered", () => {
    assert.equal(lookupsUnreachable([unwritable, unwritable, unwritable]), false);
  });

  test("names the services the lookups that stopped it couldn't reach", () => {
    const lrclib = { kind: "failed", reason: "lookup", services: ["LRCLIB"] } as const;
    const both = { kind: "failed", reason: "lookup", services: ["Deezer", "LRCLIB"] } as const;
    assert.deepEqual(unreachableServices([updated(), lrclib, lrclib, lrclib]), ["LRCLIB"]);
    assert.deepEqual(unreachableServices([lrclib, lrclib, both]), ["LRCLIB", "Deezer"]);
    // A failure that doesn't say which service (an older outcome) names none.
    assert.deepEqual(unreachableServices([offline, offline, offline]), []);
  });

  test("asks LRCLIB for missing lyrics and Deezer for the rest", () => {
    assert.deepEqual(fixServices(indexed("No lyrics", false, "Rock")), ["LRCLIB"]);
    assert.deepEqual(fixServices(indexed("No genre", true, null)), []);
    const bare = indexed("Neither", false, "Rock", { trackNumber: 1, year: null });
    assert.deepEqual(fixServices(bare), ["LRCLIB", "Deezer"]);
  });
});

const indexed = (
  title: string,
  hasLyrics: boolean,
  genre: string | null,
  place: { trackNumber: number | null; year: number | null } = { trackNumber: 1, year: 1997 },
  explicit: ExplicitFlag = "clean",
) => ({ title, hasLyrics, genre, ...place, explicit });

/** A song with lyrics, a genre, a track number, a year, an explicit flag and a cover: only its flag can be missing. */
const complete = (title: string, explicit: ExplicitFlag) =>
  indexed(title, true, "Rock", { trackNumber: 1, year: 1997 }, explicit);

describe("canFixSong", () => {
  test("is whether a song lacks lyrics, a track number, a year or a genre", () => {
    assert.equal(canFixSong(indexed("Everything", true, "Rock")), false);
    assert.equal(canFixSong(indexed("No lyrics", false, "Rock")), true);
    assert.equal(canFixSong(indexed("No genre", true, null)), true);
    assert.equal(
      canFixSong(indexed("No number", true, "Rock", { trackNumber: null, year: 1 })),
      true,
    );
    assert.equal(
      canFixSong(indexed("No year", true, "Rock", { trackNumber: 1, year: null })),
      true,
    );
  });

  test("a song the index knows has no cover lacks one, unless Wave can't write to its format", () => {
    const everything = indexed("Everything", true, "Rock");
    assert.equal(canFixSong({ ...everything, thumbPath: null, path: "/m/a.mp3" }), true);
    assert.equal(canFixSong({ ...everything, thumbPath: "/a.thumb.jpg", path: "/m/a.mp3" }), false);
    assert.equal(canFixSong({ ...everything, thumbPath: null, path: "/m/a.opus" }), false);
    assert.equal(canFixSong(everything), false);
    assert.deepEqual(fixLookups({ ...everything, thumbPath: null }), {
      lyrics: false,
      deezer: true,
    });
  });

  test("fills in a cover only for a song without one", () => {
    const found = { ...nothingFound, coverUrl: "https://c/x.jpg" };
    const everything = indexed("Everything", true, "Rock");
    assert.equal(
      missingTags(found, { ...everything, thumbPath: null }).coverUrl,
      "https://c/x.jpg",
    );
    assert.equal(missingTags(found, { ...everything, thumbPath: "/t.jpg" }).coverUrl, undefined);
  });

  test("a song whose explicit flag was never checked lacks it; a checked one doesn't", () => {
    assert.equal(canFixSong(complete("Unknown", "unknown")), true);
    assert.equal(canFixSong(complete("Explicit", "explicit")), false);
    assert.equal(canFixSong(complete("Clean", "clean")), false);
  });

  test("a song in a format Wave can't write tags to (Opus, raw AAC) never lacks the flag", () => {
    const at = (path: string) => ({ ...complete("Unknown", "unknown"), path });
    assert.equal(canFixSong(at("/Music/Airbag.opus")), false);
    assert.equal(canFixSong(at("/Music/Airbag.AAC")), false);
    assert.equal(canFixSong(at("/Music/Airbag.mp3")), true);
    assert.equal(canFixSong({ ...at("/Music/Airbag.opus"), hasLyrics: false }), true);
  });

  test("counts a blank genre and a track number or year of 0 as none", () => {
    assert.equal(canFixSong(indexed("Blank", true, "  ")), true);
    assert.equal(canFixSong(indexed("Zeros", true, "Rock", { trackNumber: 0, year: 1 })), true);
    assert.equal(canFixSong(indexed("Zeros", true, "Rock", { trackNumber: 1, year: 0 })), true);
  });
});

test("an update at 51 of 930 resumes in order even when finished songs still lack tags", () => {
  const songs = Array.from({ length: 930 }, (_, i) => ({
    ...indexed("Song", false, null),
    path: `/${i}.mp3`,
  }));
  const paths = songs.map((track) => track.path);
  const resumed = resumeFixSongs(paths, 51, songs.toReversed());
  assert.equal(resumed.fix.length, 879);
  assert.equal(resumed.fix[0]?.path, "/51.mp3");
  assert.equal(resumed.fix.at(-1)?.path, "/929.mp3");
  assert.equal(resumed.skipped, 0);
});

test("resuming skips removed and newly complete files and ignores new library additions", () => {
  const current = { ...indexed("Changed", true, null), path: "/changed.mp3" };
  const library = [
    { ...complete("Done", "clean"), path: "/done.mp3" },
    { ...current, path: "/new.mp3" },
    current,
  ];
  assert.deepEqual(resumeFixSongs(["/gone.mp3", "/done.mp3", current.path], 0, library), {
    fix: [current],
    skipped: 2,
  });
});

describe("songsToFix", () => {
  test("fixes the songs missing something, in order, and skips those that have everything", () => {
    const songs = [
      indexed("Everything", true, "Rock"),
      indexed("No genre", true, null),
      indexed("No lyrics", false, "Rock"),
      indexed("No number", true, "Rock", { trackNumber: null, year: 1997 }),
      indexed("Everything again", true, "Jazz"),
      indexed("Zero year", true, "Rock", { trackNumber: 4, year: 0 }),
    ];
    const run = songsToFix(songs);
    assert.deepEqual(
      run.fix.map((fixed) => fixed.title),
      ["No genre", "No lyrics", "No number", "Zero year"],
    );
    assert.equal(run.skipped, 2);
  });

  test("includes a song with everything but its explicit flag, and skips checked ones", () => {
    const run = songsToFix([
      complete("Unchecked", "unknown"),
      complete("Explicit", "explicit"),
      complete("Clean", "clean"),
    ]);
    assert.deepEqual(
      run.fix.map((fixed) => fixed.title),
      ["Unchecked"],
    );
    assert.equal(run.skipped, 2);
  });

  test("skips an Opus song with everything Wave can write, so a second run doesn't search it again", () => {
    const run = songsToFix([{ ...complete("Opus", "unknown"), path: "/Music/Opus.opus" }]);
    assert.deepEqual(run, { fix: [], skipped: 1 });
  });

  test("hands back the songs as given, for the run to fix them", () => {
    const given = indexed("Neither", false, null);
    assert.equal(songsToFix([given]).fix[0], given);
  });

  test("an empty Library fixes and skips nothing", () => {
    assert.deepEqual(songsToFix([]), { fix: [], skipped: 0 });
  });

  test("leaves out the songs the run going on was given already, without counting them skipped", () => {
    const at = (title: string, hasLyrics: boolean) => ({
      ...indexed(title, hasLyrics, "Rock"),
      path: `/Music/${title}.mp3`,
    });
    // Airbag and Lucky are being fixed; Exit Music was skipped as having everything.
    const given = new Set(["/Music/Airbag.mp3", "/Music/Lucky.mp3", "/Music/Exit Music.mp3"]);
    const run = songsToFix(
      [at("Lucky", false), at("Karma Police", false), at("Let Down", true), at("Exit Music", true)],
      given,
    );
    assert.deepEqual(
      run.fix.map((fixed) => fixed.title),
      ["Karma Police"],
    );
    assert.equal(run.skipped, 1);
  });

  test("takes a song given twice once", () => {
    const song = { ...indexed("Airbag", false, "Rock"), path: "/Music/Airbag.mp3" };
    assert.deepEqual(songsToFix([song, { ...song }]), { fix: [song], skipped: 0 });
  });

  test("counts a song with everything given twice as skipped once", () => {
    const song = { ...indexed("Let Down", true, "Rock"), path: "/Music/Let Down.mp3" };
    assert.deepEqual(songsToFix([song, { ...song }]), { fix: [], skipped: 1 });
  });
});

describe("fixLookups", () => {
  test("searches LRCLIB only for a song without lyrics", () => {
    assert.equal(fixLookups(indexed("No lyrics", false, "Rock")).lyrics, true);
    assert.equal(fixLookups(indexed("No genre", true, null)).lyrics, false);
  });

  test("asks Deezer only for a song missing a track number or a year, never for its genre", () => {
    assert.equal(fixLookups(indexed("No lyrics", false, "Rock")).deezer, false);
    assert.equal(fixLookups(indexed("No genre", true, null)).deezer, false);
    const unnumbered = indexed("No number", true, "Rock", { trackNumber: null, year: 1997 });
    assert.equal(fixLookups(unnumbered).deezer, true);
    const undated = indexed("No year", true, "Rock", { trackNumber: 1, year: null });
    assert.equal(fixLookups(undated).deezer, true);
  });

  test("asks Deezer (its search alone) for a song whose explicit flag was never checked", () => {
    assert.deepEqual(fixLookups(complete("Unchecked", "unknown")), {
      lyrics: false,
      deezer: true,
    });
  });

  test("a song that has everything makes no request", () => {
    assert.deepEqual(fixLookups(indexed("Everything", true, "Rock")), {
      lyrics: false,
      deezer: false,
    });
  });
});

describe("deezerFollowUps", () => {
  const ownAlbum = { trackId: 16, albumId: 1, onSongsAlbum: true, explicit: "unknown" } as const;
  const otherAlbum = { ...ownAlbum, onSongsAlbum: false };
  const place = (trackNumber: number | null, year: number | null) => ({ trackNumber, year });

  test("fetches the album for a missing year only when it's the song's own", () => {
    const undated = indexed("No year", true, "Rock", place(1, null));
    assert.equal(deezerFollowUps(undated, ownAlbum).album, true);
    assert.equal(deezerFollowUps(undated, otherAlbum).album, false);
  });

  test("skips the album when the song has its year, even without a genre", () => {
    const unnumbered = indexed("No number", true, null, place(null, 1997));
    assert.equal(deezerFollowUps(unnumbered, ownAlbum).album, false);
  });

  test("the explicit flag needs nothing past the search: Deezer's match carries it", () => {
    assert.deepEqual(deezerFollowUps(complete("Unchecked", "unknown"), ownAlbum), {
      album: false,
      tracklist: false,
    });
    // A song missing everything still makes Deezer's three requests at most.
    const bare = indexed("Bare", false, null, place(null, null), "unknown");
    assert.deepEqual(deezerFollowUps(bare, ownAlbum), { album: true, tracklist: true });
  });

  test("fetches the tracklist only for a missing track number, on the song's own album", () => {
    const unnumbered = indexed("No number", true, "Rock", place(null, 1997));
    assert.equal(deezerFollowUps(unnumbered, ownAlbum).tracklist, true);
    assert.equal(deezerFollowUps(unnumbered, otherAlbum).tracklist, false);
    assert.equal(deezerFollowUps(indexed("No genre", true, null), ownAlbum).tracklist, false);
  });
});

describe("missingTags", () => {
  const found = {
    lyrics: { synced: true, text: "[00:01.00] Hey" },
    genre: "Rock",
    trackNumber: 3,
    discNumber: null,
    year: 1997,
    explicit: "explicit",
  } as const;
  const bare = {
    hasLyrics: false,
    genre: null,
    trackNumber: null,
    year: null,
    explicit: "unknown",
  } as const;

  test("keeps everything a song lacks", () => {
    assert.deepEqual(missingTags(found, bare), found);
  });

  test("never replaces lyrics or a genre the song already has", () => {
    assert.deepEqual(missingTags(found, { ...bare, hasLyrics: true, genre: "Indie" }), {
      ...found,
      lyrics: null,
      genre: null,
    });
    assert.deepEqual(missingTags(found, { ...bare, hasLyrics: true }), {
      ...found,
      lyrics: null,
    });
    assert.deepEqual(missingTags(found, { ...bare, genre: "Indie" }), { ...found, genre: null });
  });

  test("never replaces a track number or year the song already has", () => {
    assert.deepEqual(missingTags(found, { ...bare, trackNumber: 1, year: 2020 }), {
      ...found,
      trackNumber: null,
      year: null,
    });
  });

  test("fills in an explicit flag never checked, and never replaces a checked one", () => {
    assert.equal(missingTags(found, bare).explicit, "explicit");
    assert.equal(missingTags(found, { ...bare, explicit: "clean" }).explicit, "unknown");
    assert.equal(missingTags({ ...found, explicit: "clean" }, bare).explicit, "clean");
    assert.equal(
      missingTags({ ...found, explicit: "clean" }, { ...bare, explicit: "explicit" }).explicit,
      "unknown",
    );
  });

  test("counts a blank genre as none", () => {
    assert.equal(missingTags(found, { ...bare, hasLyrics: true, genre: " " }).genre, "Rock");
  });
});

const result = (title: string, outcome: SongTagOutcome) => ({ title, outcome });

describe("describeTagLookups", () => {
  test("says what one song got", () => {
    assert.deepEqual(describeTagLookups([result("Airbag", updated())]), {
      title: "Song fixed",
      message: "Filled in the lyrics and genre of “Airbag”.",
    });
    assert.deepEqual(describeTagLookups([result("Airbag", updated("none", "tags"))]), {
      title: "Song fixed",
      message: "Filled in the genre of “Airbag”.",
    });
    assert.deepEqual(describeTagLookups([result("Airbag", updated("tags", "none"))]), {
      title: "Song fixed",
      message: "Filled in the lyrics of “Airbag”.",
    });
  });

  test("says when one song's track number or year was filled in", () => {
    const both = { trackNumber: "tags", year: "tags" } as const;
    assert.deepEqual(describeTagLookups([result("Airbag", updated("tags", "tags", both))]), {
      title: "Song fixed",
      message: "Filled in the lyrics, genre, track number and year of “Airbag”.",
    });
    assert.equal(
      describeTagLookups([result("Airbag", updated("none", "tags", { year: "tags" }))]).message,
      "Filled in the genre and year of “Airbag”.",
    );
    assert.equal(
      describeTagLookups([result("Airbag", updated("none", "none", { trackNumber: "tags" }))])
        .message,
      "Filled in the track number of “Airbag”.",
    );
  });

  test("says when one song's explicit flag was filled in", () => {
    assert.equal(
      describeTagLookups([result("Airbag", updated("none", "none", { explicit: "tags" }))]).message,
      "Filled in the explicit flag of “Airbag”.",
    );
    assert.equal(
      describeTagLookups([result("Airbag", updated("tags", "tags", { explicit: "tags" }))]).message,
      "Filled in the lyrics, genre and explicit flag of “Airbag”.",
    );
  });

  test("says when one song's lyrics went into a sidecar file", () => {
    assert.deepEqual(describeTagLookups([result("Airbag", updated("sidecar", "notWritten"))]), {
      title: "Song fixed",
      message:
        "Wave can't write tags to this file's format, so the lyrics were saved beside it as an .lrc file and the genre wasn't written.",
    });
    const opus = { trackNumber: "notWritten", year: "notWritten" } as const;
    assert.deepEqual(
      describeTagLookups([result("Airbag", updated("sidecar", "notWritten", opus))]),
      {
        title: "Song fixed",
        message:
          "Wave can't write tags to this file's format, so the lyrics were saved beside it as an .lrc file and the genre, track number and year weren't written.",
      },
    );
    assert.deepEqual(
      describeTagLookups([result("Airbag", updated("sidecar", "none", { year: "notWritten" }))])
        .message,
      "Wave can't write tags to this file's format, so the lyrics were saved beside it as an .lrc file and the year wasn't written.",
    );
  });

  test("says when nothing was found or a lookup failed", () => {
    assert.deepEqual(describeTagLookups([result("Airbag", notFound)]), {
      title: "Nothing found",
      message: "Nothing “Airbag” is missing was found. The file wasn't changed.",
    });
    assert.deepEqual(describeTagLookups([result("Airbag", offline)]), {
      title: "Couldn't look up “Airbag”",
      message: "LRCLIB or Deezer couldn't be reached. The file wasn't changed.",
    });
    assert.deepEqual(describeTagLookups([result("Airbag", unwritable)]), {
      title: "Couldn't update “Airbag”",
      message: "Wave couldn't write to the file. It wasn't changed.",
    });
  });

  test("sums up many songs: fixed, not found, failed, and the sidecar files", () => {
    const results = [
      result("A", updated()),
      result("B", updated("sidecar", "notWritten")),
      result("C", notFound),
      result("D", offline),
      result("E", updated("sidecar", "notWritten")),
    ];
    assert.deepEqual(describeTagLookups(results), {
      title: "Songs fixed",
      message:
        "3 fixed · 1 not found · 1 failed\n\nLyrics saved as .lrc files, genre not written (Wave can't write tags to their format): B, E.",
    });
  });

  test("lists a few sidecar songs and counts the rest", () => {
    const results = ["A", "B", "C", "D", "E", "F", "G"].map((title) =>
      result(title, updated("sidecar", "none")),
    );
    assert.match(describeTagLookups(results).message, /: A, B, C, D, E and 2 more\.$/);
  });

  test("counts a song whose explicit flag was all that was written as fixed", () => {
    const flagOnly = updated("none", "none", { explicit: "tags" });
    assert.match(
      describeTagLookups([result("A", flagOnly), result("B", notFound)]).message,
      /^1 fixed · 1 not found · 0 failed$/,
    );
    assert.equal(tagLookupsToast([result("A", flagOnly)]), "Fixed “A”");
    assert.equal(tagLookupsToast([result("A", flagOnly), result("B", flagOnly)]), "Fixed 2 songs");
  });

  test("counts a song whose track number and year were all that was written as fixed", () => {
    const placeOnly = updated("none", "none", { trackNumber: "tags", year: "tags" });
    const results = [result("A", placeOnly), result("B", notFound)];
    assert.match(describeTagLookups(results).message, /^1 fixed · 1 not found · 0 failed$/);
  });

  test("says how many songs were skipped as already having everything", () => {
    const results = [result("A", updated()), result("B", notFound)];
    assert.deepEqual(describeTagLookups(results, undefined, 1_204), {
      title: "Songs fixed",
      message:
        "1 fixed · 1 not found · 0 failed\n\n1,204 songs already had lyrics, a genre, a track number, a year, an explicit flag and a cover, so they were skipped.",
    });
    assert.deepEqual(describeTagLookups(results, { left: 3, stopped: "cancelled" }, 1), {
      title: "Fix Songs stopped",
      message:
        "1 fixed · 1 not found · 0 failed\n\n1 song already had lyrics, a genre, a track number, a year, an explicit flag and a cover, so it was skipped.\n\n3 songs weren't looked up.",
    });
  });

  test("sums up one song looked up beside skipped ones as a run, not as that song", () => {
    assert.deepEqual(describeTagLookups([result("A", updated())], undefined, 2), {
      title: "Songs fixed",
      message:
        "1 fixed · 0 not found · 0 failed\n\n2 songs already had lyrics, a genre, a track number, a year, an explicit flag and a cover, so they were skipped.",
    });
  });

  test("says when every song already had everything", () => {
    assert.deepEqual(describeTagLookups([], undefined, 40), {
      title: "Nothing to fix",
      message:
        "All 40 songs already have lyrics, a genre, a track number, a year, an explicit flag and a cover.",
    });
    assert.equal(
      describeTagLookups([], undefined, 1).message,
      "The only song already has lyrics, a genre, a track number, a year, an explicit flag and a cover.",
    );
  });

  test("says how a run that stopped early ended", () => {
    const results = [result("A", updated()), result("B", notFound)];
    assert.deepEqual(describeTagLookups(results, { left: 10, stopped: "cancelled" }), {
      title: "Fix Songs stopped",
      message: "1 fixed · 1 not found · 0 failed\n\n10 songs weren't looked up.",
    });
    assert.deepEqual(describeTagLookups(results, { left: 1, stopped: "unreachable" }), {
      title: "Fix Songs stopped",
      message:
        "1 fixed · 1 not found · 0 failed\n\nLRCLIB and Deezer couldn't be reached, so 1 song wasn't looked up.",
    });
  });
});

describe("tagLookupsToast", () => {
  test("names the one song fixed", () => {
    assert.equal(tagLookupsToast([result("Airbag", updated())]), "Fixed “Airbag”");
  });

  test("says when the one song's lyrics went into an .lrc file", () => {
    assert.equal(
      tagLookupsToast([result("Airbag", updated("sidecar", "notWritten"))]),
      "Fixed “Airbag” · lyrics saved as .lrc",
    );
  });

  test("says when nothing was found for the one song, or it failed", () => {
    assert.equal(tagLookupsToast([result("Airbag", notFound)]), "Nothing found for “Airbag”");
    assert.equal(tagLookupsToast([result("Airbag", offline)]), "Couldn't look up “Airbag”");
    assert.equal(tagLookupsToast([result("Airbag", unwritable)]), "Couldn't update “Airbag”");
  });

  test("counts many songs, leaving out the counts that are zero", () => {
    const results = [
      result("A", updated()),
      result("B", updated("sidecar", "notWritten")),
      result("C", updated()),
      result("D", notFound),
    ];
    assert.equal(tagLookupsToast(results), "Fixed 3 songs · 1 not found");
    assert.equal(
      tagLookupsToast([result("A", updated()), result("B", offline), result("C", unwritable)]),
      "Fixed 1 song · 2 failed",
    );
    assert.equal(
      tagLookupsToast([result("A", notFound), result("B", notFound)]),
      "Nothing fixed · 2 not found",
    );
  });

  test("counts the songs skipped as already complete, as a run rather than one song", () => {
    assert.equal(
      tagLookupsToast([result("A", updated()), result("B", notFound)], undefined, 1_204),
      "Fixed 1 song · 1 not found · 1,204 already complete",
    );
    assert.equal(
      tagLookupsToast([result("A", updated())], undefined, 2),
      "Fixed 1 song · 2 already complete",
    );
  });

  test("says when every song already had everything", () => {
    assert.equal(tagLookupsToast([], undefined, 40), "Nothing to fix");
    assert.equal(tagLookupsToast([], undefined, 1), "Nothing to fix");
  });

  test("says how many songs a run that stopped early didn't get to", () => {
    const results = [result("A", updated()), result("B", notFound)];
    assert.equal(
      tagLookupsToast(results, { left: 10, stopped: "cancelled" }),
      "Fixed 1 song · 1 not found · 10 not looked up",
    );
    assert.equal(
      tagLookupsToast(results, { left: 1, stopped: "unreachable" }),
      "Fixed 1 song · 1 not found · 1 not looked up (offline)",
    );
    assert.equal(
      tagLookupsToast([result("A", updated())], { left: 3, stopped: "cancelled" }),
      "Fixed 1 song · 3 not looked up",
    );
    assert.equal(
      tagLookupsToast([], { left: 5, stopped: "cancelled" }),
      "Nothing fixed · 5 not looked up",
    );
  });
});

describe("a music video downloaded as a song (#1952)", () => {
  // A tester's "Jumpsuit": the official video's audio (4:58, its intro included), no album, the
  // video's thumbnail as its cover, and no year or track number.
  const video = {
    title: "Jumpsuit",
    artist: "twenty one pilots",
    album: null,
    durationMs: 298_609,
  };
  const onDeezer = (overrides: Partial<GenreCandidate> = {}): GenreCandidate => ({
    trackId: 1,
    title: "Jumpsuit",
    artist: "Twenty One Pilots",
    album: "Trench",
    albumId: 10,
    durationMs: 238_000,
    explicit: "clean",
    coverUrl: "https://cdn/trench.jpg",
    ...overrides,
  });
  const has = {
    hasLyrics: true,
    genre: "Alternativo",
    trackNumber: null,
    year: null,
    explicit: "clean",
    thumbPath: "/artwork/video.thumb.jpg",
    path: "/Music/Wave/Jumpsuit.m4a",
    albumless: "video",
  } as const;

  test("its album on Deezer is the album track it is the video of", () => {
    const single = onDeezer({ trackId: 2, album: "Jumpsuit", albumId: 20 });
    assert.deepEqual(pickDeezerVideoAlbum(video, [single, onDeezer()]), {
      trackId: 1,
      albumId: 10,
      album: "Trench",
      onSongsAlbum: true,
      explicit: "clean",
      coverUrl: "https://cdn/trench.jpg",
    });
    // Only a single named after it: that's the album.
    assert.equal(pickDeezerVideoAlbum(video, [single])?.album, "Jumpsuit");
  });

  test("never a live take, another song, or a recording too far from the video's length", () => {
    const live = onDeezer({ title: "Jumpsuit (Live)", album: "Trench (Live)" });
    assert.equal(pickDeezerVideoAlbum(video, [live]), null);
    assert.equal(pickDeezerVideoAlbum(video, [onDeezer({ title: "Levitate" })]), null);
    assert.equal(pickDeezerVideoAlbum(video, [onDeezer({ durationMs: 200_000 })]), null);
    assert.equal(pickDeezerVideoAlbum(video, [onDeezer({ durationMs: 310_000 })]), null);
    assert.equal(pickDeezerVideoAlbum(video, [onDeezer({ artist: "Someone Else" })]), null);
  });

  test("its music video note is set aside", () => {
    const titled = { ...video, title: "Jumpsuit (Official Video)" };
    assert.equal(pickDeezerVideoAlbum(titled, [onDeezer()])?.album, "Trench");
  });

  test("Deezer's album gives it its album, year, place and cover", () => {
    const match = pickDeezerVideoAlbum(video, [onDeezer()]);
    assert.ok(match !== null);
    assert.deepEqual(deezerFollowUps(has, match), { album: true, tracklist: true });
    const found = deezerTags(match, { genres: [], year: 2018 }, [
      { trackId: 1, trackNumber: 1, discNumber: 1 },
    ]);
    assert.deepEqual(found, {
      trackNumber: 1,
      discNumber: null,
      year: 2018,
      explicit: "clean",
      coverUrl: "https://cdn/trench.jpg",
      album: "Trench",
    });
    // The thumbnail is the video's, never the owner's: Deezer's cover replaces it.
    assert.deepEqual(missingTags({ ...found, lyrics: null, genre: null }, has), {
      lyrics: null,
      genre: null,
      trackNumber: 1,
      discNumber: null,
      year: 2018,
      explicit: "unknown",
      coverUrl: "https://cdn/trench.jpg",
      album: "Trench",
      replaceCover: true,
    });
  });

  test("Fix Song shows while Deezer may still find its album, and asks Deezer", () => {
    assert.equal(canFixSong(has), true);
    assert.deepEqual(fixLookups(has), { lyrics: false, deezer: true });
    // Deezer answered nothing: running it again would find the same nothing.
    assert.equal(canFixSong({ ...has, albumless: "song" }), false);
    // Any song without an album lacks a year and a track number it can't be given.
    const plain = { ...has, albumless: "song", thumbPath: null } as const;
    assert.equal(canFixSong(plain), true);
    assert.deepEqual(fixLookups({ ...plain, thumbPath: "/a.jpg" }), {
      lyrics: false,
      deezer: false,
    });
  });

  test("Deezer answering without its album is not found; a failed lookup isn't", () => {
    const answered = settledTags(null, { ok: true, value: null });
    assert.ok(answered !== null);
    assert.equal(videoAlbumNotFound(has, answered), true);
    const found = settledTags(null, {
      ok: true,
      value: { ...deezerTags(pickDeezerVideoAlbum(video, [onDeezer()])!, null, null) },
    });
    assert.equal(videoAlbumNotFound(has, found!), false);
    const failed = settledTags({ ok: true, value: null }, { ok: false });
    assert.equal(videoAlbumNotFound(has, failed!), false);
    assert.equal(videoAlbumNotFound({ ...has, albumless: null }, answered), false);
  });

  test("the quiet run's log line counts how each went", () => {
    const written: TagWriteReport = {
      lyrics: "none",
      genre: "none",
      trackNumber: "tags",
      year: "tags",
      explicit: "none",
      cover: "tags",
      album: "tags",
    };
    assert.equal(
      videoAlbumsLine(
        [{ kind: "updated", written }, { kind: "notFound" }, { kind: "failed", reason: "lookup" }],
        "done",
      ),
      "Music videos without an album, looked up on Deezer: 3 asked, 1 fixed, 1 not found, 1 failed",
    );
    assert.match(videoAlbumsLine([], "unreachable"), /stopped, Deezer couldn't be reached$/);
    assert.match(
      describeTagLookups([{ title: "Jumpsuit", outcome: { kind: "updated", written } }]).message,
      /album/,
    );
  });

  test("writing its album is an update", () => {
    const report: TagWriteReport = {
      lyrics: "none",
      genre: "none",
      trackNumber: "none",
      year: "none",
      explicit: "none",
      album: "tags",
    };
    const found = { ...settledTags(null, { ok: true, value: null })!, album: "Trench" };
    assert.deepEqual(songTagOutcome(found, report), { kind: "updated", written: report });
  });
});
