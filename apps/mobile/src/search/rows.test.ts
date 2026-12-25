/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type {
  GeniusLyricsHit,
  SearchResults,
  YtArtistCandidate,
  YtCommunityPlaylist,
  YtSectionView,
} from "@wave/core";
import { searchKeyRow } from "@wave/core";
import type { SongRow } from "@wave/client";
import type { NativeYtSong } from "@/native/waveYtMusic";
import type { LocalLyricsHit } from "./lyricsSearch.ts";
import type { SearchHit } from "./searchIndex.ts";
import {
  geniusCandidates,
  namedSongOnTop,
  namesTopResult,
  searchLayout,
  searchFilterCounts,
  searchKeyKind,
  songParts,
  songResults,
  ytFooterRows,
  type PlacedYtSongs,
} from "./rows.ts";

const resultRows = (...args: Parameters<typeof searchLayout>) => searchLayout(...args).rows;

const noPlaced: PlacedYtSongs = { songs: [], rowOf: new Map() };
const empty: SearchResults<SearchHit> = { top: null, groups: [] };

const lyricHits = (count: number): LocalLyricsHit[] =>
  Array.from({ length: count }, (_, index) => ({
    source: "library",
    song: { id: index + 1, title: `Song ${index + 1}`, artist: "Artist" } as SongRow,
    line: "Trem bala",
    timeMs: null,
    ranges: [
      { start: 0, end: 4 },
      { start: 5, end: 9 },
    ],
  }));

const geniusHits = (count: number): GeniusLyricsHit[] =>
  Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    title: `Genius song ${index + 1}`,
    artist: "Artist",
    credit: "Artist",
    url: `https://genius.com/${index + 1}`,
    artworkUrl: null,
  }));

describe("Search lyric section", () => {
  test("a phrase puts Lyrics first when there is no top result", () => {
    const rows = resultRows(
      empty,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      lyricHits(1),
      false,
      "one two three",
    );
    assert.equal(rows[0]?.type, "heading");
    assert.equal(rows[0]?.key, "heading:lyrics");
  });

  test("short queries put Lyrics after Songs and initially show five with Show all", () => {
    const songs: SearchResults<SearchHit> = {
      top: null,
      groups: [{ kind: "song", items: [], total: 0 }],
    };
    const rows = resultRows(
      songs,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      lyricHits(6),
      false,
      "two words",
    );
    const heading = rows.findIndex((row) => row.key === "heading:lyrics");
    assert.ok(heading > rows.findIndex((row) => row.key === "heading:song"));
    assert.equal(rows.filter((row) => row.type === "lyric").length, 5);
    assert.equal(rows.at(-1)?.type, "moreLyrics");

    const expanded = resultRows(
      songs,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      lyricHits(6),
      true,
      "two words",
    );
    assert.equal(expanded.filter((row) => row.type === "lyric").length, 6);
    assert.equal(
      expanded.some((row) => row.type === "moreLyrics"),
      false,
    );
  });

  test("a song already in Songs is not repeated in Lyrics", () => {
    const song = { id: 1, title: "Trem bala", artist: "Artist" } as SongRow;
    const hit: SearchHit = { kind: "song", name: song.title, also: [], song };
    const results: SearchResults<SearchHit> = {
      top: hit,
      groups: [{ kind: "song", items: [hit], total: 1 }],
    };
    const rows = resultRows(
      results,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      lyricHits(1),
      false,
      "trem bala",
    );
    assert.equal(
      rows.some((row) => row.type === "lyric"),
      false,
    );
  });

  test("Genius omits songs already shown in Lyrics or Songs", () => {
    const original = {
      id: 7,
      title: "Just Pretend",
      artist: "Bad Omens",
      album: "The Death of Peace of Mind",
      durationMs: 205_000,
    } as SongRow;
    const hits: GeniusLyricsHit[] = [
      {
        id: 1,
        title: "Just Pretend (Acoustic)",
        artist: "The Veer Union",
        credit: "The Veer Union",
        url: "https://genius.com/1",
        artworkUrl: null,
      },
      {
        id: 2,
        title: "Just Pretend",
        artist: "Bad Omens",
        credit: "Bad Omens",
        url: "https://genius.com/2",
        artworkUrl: null,
      },
    ];
    const query = "i can wait for you at the bottom";
    const geniusIds = (rows: ReturnType<typeof resultRows>) =>
      rows.flatMap((row) => (row.type === "geniusLyric" ? [row.hit.id] : []));

    // The Library holds the song, but its file has no lyrics: no local result shows it.
    const noLocal = resultRows(
      empty,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      [],
      false,
      query,
      hits,
    );
    assert.deepEqual(geniusIds(noLocal), [1, 2]);

    const lyricRow: LocalLyricsHit = {
      source: "library",
      song: original,
      line: "I can wait for you at the bottom",
      timeMs: null,
      ranges: [{ start: 0, end: 32 }],
    };
    const local = resultRows(
      empty,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      [lyricRow],
      false,
      query,
      hits,
    );
    assert.deepEqual(geniusIds(local), [1]);

    const inSongs: SearchResults<SearchHit> = {
      top: null,
      groups: [
        {
          kind: "song",
          items: [{ kind: "song", name: original.title, also: [], song: original }],
          total: 1,
        },
      ],
    };
    const shownInSongs = resultRows(
      inSongs,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      [lyricRow],
      false,
      query,
      hits,
    );
    // The local line wins over Songs and Genius.
    assert.deepEqual(geniusIds(shownInSongs), [1]);

    const placedLibrary: PlacedYtSongs = {
      songs: [
        {
          source: "library",
          song: {
            videoId: "just-pretend",
            title: "Just Pretend",
            artists: ["Bad Omens"],
            album: null,
            albumId: null,
            durationMs: 205_000,
            artworkUrl: null,
            explicit: false,
          },
          track: original,
        },
      ],
      rowOf: new Map(),
    };
    const placedInSongs = resultRows(
      empty,
      new Set(),
      null,
      placedLibrary,
      null,
      "en",
      [],
      false,
      query,
      hits,
    );
    assert.deepEqual(geniusIds(placedInSongs), [1]);
  });

  test("Genius keeps other versions when YT Music shows the original", () => {
    const original: NativeYtSong = {
      videoId: "party-in-the-usa",
      title: "Party In The U.S.A.",
      artists: ["Miley Cyrus"],
      album: "The Time Of Our Lives",
      albumId: null,
      durationMs: 202_000,
      artworkUrl: null,
      explicit: false,
    };
    const hit = (id: number, title: string, artist: string): GeniusLyricsHit => ({
      id,
      title,
      artist,
      credit: artist,
      url: `https://genius.com/${id}`,
      artworkUrl: null,
    });
    const rows = resultRows(
      empty,
      new Set(),
      null,
      { songs: [{ source: "stream", song: original }], rowOf: new Map([[original.videoId, 0]]) },
      null,
      "en",
      [],
      false,
      "it's a party in the usa",
      [
        hit(2509, "Party in the U.S.A.", "Miley Cyrus"),
        hit(1937224, "Party in the U.S.A.", "The Barden Bellas"),
        hit(7839798, "Party In The U.S.A. (Live)", "Miley Cyrus"),
      ],
    );
    const lyrics = rows.flatMap((row) => (row.type === "geniusLyric" ? [row.hit.id] : []));
    assert.deepEqual(lyrics, [1937224, 7839798]);
    // Genius has no line to show, so its songs follow Songs (#2882).
    assert.equal(rows[0]?.key, "heading:song");
    const online = rows.findIndex((row) => row.key === "heading:lyricsOnline");
    assert.ok(online > rows.findIndex((row) => row.type === "ytSong"));
    assert.equal(rows[online + 1]?.type, "geniusLyric");
    assert.equal(
      rows.some((row) => row.type === "ytSong" && row.song.videoId === original.videoId),
      true,
    );
  });

  test("Genius follows local hits, shows five hits, and expands to its first page", () => {
    const rows = resultRows(
      empty,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      lyricHits(1),
      false,
      "one two three",
      geniusHits(20),
    );
    assert.equal(rows[1]?.type, "lyric");
    assert.equal(rows[2]?.key, "heading:lyricsOnline");
    assert.equal(rows[3]?.type, "geniusLyric");
    assert.equal(rows.filter((row) => row.type === "geniusLyric").length, 5);
    assert.equal(rows.at(-1)?.type, "moreLyrics");

    const expanded = resultRows(
      empty,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      lyricHits(1),
      true,
      "one two three",
      geniusHits(20),
    );
    assert.equal(expanded.filter((row) => row.type === "geniusLyric").length, 20);
  });

  test("online lyrics states appear in Lyrics only for eligible queries", () => {
    const signedOut = resultRows(
      empty,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      [],
      false,
      "one two three",
      [],
      "signedOut",
    );
    assert.deepEqual(
      signedOut.map((row) => row.type),
      ["heading", "geniusState"],
    );
    const signInRow = signedOut.at(-1);
    assert.equal(signInRow?.type, "geniusState");
    if (signInRow?.type === "geniusState") assert.equal(signInRow.status, "signedOut");

    const offline = resultRows(
      empty,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      lyricHits(1),
      false,
      "one two three",
      [],
      "offline",
    );
    assert.equal(
      offline.some((row) => row.type === "lyric"),
      true,
    );
    assert.equal(offline.at(-1)?.type, "geniusState");

    const short = resultRows(
      empty,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      [],
      false,
      "two words",
      [],
      "failed",
    );
    assert.equal(
      short.some((row) => row.type === "geniusState"),
      false,
    );
  });

  test("saved streamed songs keep one lyric row and leave out their YT result duplicate", () => {
    const song = {
      videoId: "streamed-video",
      title: "Streamed song",
      artists: ["Artist"],
      album: null,
      albumId: null,
      durationMs: 180_000,
      artworkUrl: null,
      explicit: false,
    } satisfies NativeYtSong;
    const hit = {
      source: "stream",
      song,
      line: "remembered lyric",
      timeMs: null,
      ranges: [{ start: 0, end: 10 }],
    } as const;
    const rows = resultRows(
      empty,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      [hit],
      false,
      "three words here",
    );
    const lyric = rows.find((row) => row.type === "lyric");
    assert.equal(lyric?.type, "lyric");
    if (lyric?.type === "lyric") {
      assert.equal(lyric.key, "lyrics:yt:streamed-video");
      assert.equal(lyric.hit.source, "stream");
    }

    const sameSong = resultRows(
      empty,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      [hit],
      false,
      "three words here",
      [
        {
          id: 99,
          title: song.title,
          artist: "Artist",
          credit: "Artist",
          url: "https://genius.com/streamed-song",
          artworkUrl: null,
        },
      ],
    );
    assert.equal(
      sameSong.some((row) => row.type === "geniusLyric"),
      false,
    );

    const alreadyShown: PlacedYtSongs = {
      songs: [{ source: "stream", song }],
      rowOf: new Map([[song.videoId, 0]]),
    };
    const deduplicated = resultRows(
      empty,
      new Set(),
      null,
      alreadyShown,
      null,
      "en",
      [hit],
      false,
      "three words here",
    );
    assert.equal(
      deduplicated.some((row) => row.type === "ytSong"),
      false,
    );
  });
});

describe("Search groups", () => {
  const ytSong = (videoId: string, title: string, artist: string): NativeYtSong => ({
    videoId,
    title,
    artists: [artist],
    album: null,
    albumId: null,
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
  });
  const ytArtist = (name: string): YtArtistCandidate => ({
    name,
    browseId: `UC-${name}`,
    audience: null,
  });
  const online = (
    songs: readonly NativeYtSong[],
    artists: readonly YtArtistCandidate[],
  ): YtSectionView<NativeYtSong> => ({
    songs,
    artists,
    albums: [],
    playlists: [],
    top: songs[0] === undefined ? null : { kind: "song", song: songs[0] },
    namedInLibrary: null,
    note: null,
    loading: false,
    integrated: true,
  });
  const placedOf = (songs: readonly NativeYtSong[]): PlacedYtSongs => ({
    songs: songs.map((song) => ({ source: "stream", song })),
    rowOf: new Map(songs.map((song, index) => [song.videoId, index])),
  });
  const headings = (rows: ReturnType<typeof resultRows>): string[] =>
    rows.flatMap((row) => (row.type === "heading" ? [row.key] : []));

  // Two originals: a lone song on top would show once, as the top result (#2372).
  const songs = [
    ytSong("a", "Faixa Amarela", "Zeca Pagodinho"),
    ytSong("b", "Faixa Amarela (Ao Vivo)", "Zeca Pagodinho"),
    ytSong("c", "Faixa Amarela", "Beth Carvalho"),
  ];
  const artists = [ytArtist("Zeca Pagodinho"), ytArtist("Grupo Revelação")];

  test('"faixa amarela" online: the songs with that title come before artists not named so', () => {
    const rows = resultRows(
      empty,
      new Set(),
      online(songs, artists),
      placedOf(songs),
      null,
      "en",
      [],
      false,
      "faixa amarela",
    );
    assert.deepEqual(headings(rows), ["heading:top", "heading:song", "heading:artist"]);
  });

  test("an online artist named as the query comes before the Library's songs that only contain it", () => {
    const song = { id: 1, title: "Zeca Pagodinho Medley", artist: "Various", album: "Samba" };
    const hit: SearchHit = {
      kind: "song",
      name: song.title,
      also: [song.artist, song.album],
      song: song as SongRow,
    };
    const other: SearchHit = { ...hit, song: { ...song, id: 2 } as SongRow };
    const rows = resultRows(
      { top: hit, groups: [{ kind: "song", items: [hit, other], total: 2 }] },
      new Set(),
      online([], artists),
      noPlaced,
      null,
      "en",
      [],
      false,
      "zeca pagodinho",
    );
    assert.deepEqual(headings(rows), ["heading:top", "heading:artist", "heading:song"]);
  });
});

describe("Search's Community playlists shelf", () => {
  const playlist = (playlistId: string): YtCommunityPlaylist => ({
    playlistId,
    title: `Playlist ${playlistId}`,
    author: "Someone",
    artworkUrl: null,
  });
  const song: NativeYtSong = {
    videoId: "v",
    title: "Song",
    artists: ["Artist"],
    album: null,
    albumId: null,
    durationMs: null,
    artworkUrl: null,
    explicit: false,
  };
  const view = (playlists: YtCommunityPlaylist[]): YtSectionView<NativeYtSong> => ({
    songs: [song],
    artists: [],
    albums: [],
    playlists,
    top: { kind: "song", song },
    namedInLibrary: null,
    note: null,
    loading: false,
    integrated: true,
  });
  const placed: PlacedYtSongs = {
    songs: [{ source: "stream", song }],
    rowOf: new Map([[song.videoId, 0]]),
  };
  const shown = (playlists: YtCommunityPlaylist[], language: "en" | "pt-BR" = "en") =>
    resultRows(empty, new Set(), view(playlists), placed, null, language);

  test("the playlists found show under its head, after every other group", () => {
    const rows = shown([playlist("b"), playlist("a")]);
    assert.deepEqual(rows.slice(-3), [
      {
        type: "heading",
        key: "heading:community-playlists",
        label: "Community playlists · 2",
        underLead: true,
      },
      { type: "ytPlaylist", key: "yt-playlist:b", playlist: playlist("b") },
      { type: "ytPlaylist", key: "yt-playlist:a", playlist: playlist("a") },
    ]);
    assert.ok(rows.findIndex((row) => row.key === "heading:song") < rows.length - 3);
  });

  test("a search that found none shows no shelf", () => {
    const rows = shown([]);
    assert.equal(
      rows.some((row) => row.type === "ytPlaylist" || row.key === "heading:community-playlists"),
      false,
    );
  });

  test("the shelf is headed in Portuguese", () => {
    assert.deepEqual(shown([playlist("a")], "pt-BR").at(-2), {
      type: "heading",
      key: "heading:community-playlists",
      label: "Playlists da comunidade · 1",
      underLead: true,
    });
  });

  test("the line about results the Library already has shows once, above the shelf", () => {
    const allInLibrary: YtSectionView<NativeYtSong> = {
      ...view([playlist("a")]),
      songs: [],
      top: null,
      note: "allInLibrary",
    };
    const rows = [
      ...resultRows(empty, new Set(), allInLibrary, noPlaced, null, "en"),
      ...ytFooterRows(allInLibrary, "en"),
    ];
    assert.deepEqual(rows, [
      {
        type: "note",
        key: "note:yt",
        text: "Everything found online is already in your library.",
      },
      { type: "heading", key: "heading:community-playlists", label: "Community playlists · 1" },
      { type: "ytPlaylist", key: "yt-playlist:a", playlist: playlist("a") },
    ]);
  });

  test("with no shelf, that line stays under the results", () => {
    const allInLibrary: YtSectionView<NativeYtSong> = {
      ...view([]),
      songs: [],
      top: null,
      note: "allInLibrary",
    };
    assert.deepEqual(resultRows(empty, new Set(), allInLibrary, noPlaced, null, "en"), []);
    assert.deepEqual(
      ytFooterRows(allInLibrary, "en").map((row) => row.key),
      ["note:yt"],
    );
  });

  test("with nothing else found, the shelf still shows", () => {
    const only: YtSectionView<NativeYtSong> = { ...view([playlist("a")]), songs: [], top: null };
    const rows = resultRows(empty, new Set(), only, noPlaced, null, "en");
    assert.deepEqual(
      rows.map((row) => row.key),
      ["heading:community-playlists", "yt-playlist:a"],
    );
  });
});

describe("a query naming a song by its title and artist (#1470)", () => {
  const librarySong = (id: number, title: string, artist: string): SearchHit => {
    const song = { id, title, artist, album: "Album" } as SongRow;
    return { kind: "song", name: title, also: [artist, "Album"], song };
  };
  const luck = librarySong(11, "Try My Luck", "WayV");
  const cover = librarySong(12, "Try My Luck", "Someone");
  const artistHit: SearchHit = {
    kind: "artist",
    name: "WayV Try My Luck Fans",
    artist: { id: 9, name: "WayV Try My Luck Fans" },
  } as SearchHit;
  const found: SearchResults<SearchHit> = {
    top: artistHit,
    groups: [
      { kind: "artist", items: [artistHit], total: 1 },
      { kind: "song", items: [cover, luck], total: 2 },
    ],
  };
  const keys = (rows: ReturnType<typeof resultRows>): string[] => rows.map((row) => row.key);

  test("puts the Library song it names on top, title and artist in either order", () => {
    for (const query of ["try my luck wayV", "wayV try my luck"]) {
      const ranked = namedSongOnTop(found, query);
      assert.equal(ranked.top, luck);
      assert.equal(ranked.groups, found.groups);
    }
    // The title alone names both: the Library's first is on top (#1813).
    assert.equal(namedSongOnTop(found, "try my luck").top, cover);
    assert.equal(namedSongOnTop(found, "wayv"), found);
  });

  test("Lyrics follow Songs, as for a short query, and the query names the song shown", () => {
    const ranked = namedSongOnTop(found, "try my luck wayv");
    assert.equal(namesTopResult(ranked, null, "try my luck wayv"), true);
    const rows = resultRows(
      ranked,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      lyricHits(1),
      false,
      "try my luck wayv",
      geniusHits(1),
    );
    assert.deepEqual(keys(rows).slice(0, 2), ["heading:top", "top:song:11"]);
    const songs = keys(rows).indexOf("heading:song");
    const lyrics = keys(rows).indexOf("heading:lyrics");
    assert.ok(songs >= 0 && lyrics > songs);
  });

  test("puts YT Music's song it names on top when the Library lacks the song", () => {
    const streamed: NativeYtSong = {
      videoId: "luck",
      title: "Try My Luck",
      artists: ["WayV"],
      album: null,
      albumId: null,
      durationMs: 200_000,
      artworkUrl: null,
      explicit: false,
    };
    const yt: YtSectionView<NativeYtSong> = {
      songs: [streamed],
      artists: [],
      albums: [],
      playlists: [],
      top: { kind: "song", song: streamed },
      namedInLibrary: null,
      note: null,
      loading: false,
      integrated: true,
    };
    const placed: PlacedYtSongs = {
      songs: [{ source: "stream", song: streamed }],
      rowOf: new Map([["luck", 0]]),
    };
    const library: SearchResults<SearchHit> = {
      top: artistHit,
      groups: [{ kind: "artist", items: [artistHit], total: 1 }],
    };
    assert.equal(namesTopResult(library, yt, "try my luck wayv"), true);
    const rows = resultRows(
      library,
      new Set(),
      yt,
      placed,
      null,
      "en",
      lyricHits(1),
      false,
      "try my luck wayv",
    );
    assert.deepEqual(keys(rows).slice(0, 2), ["heading:top", "top:yt:luck"]);
    assert.notEqual(keys(rows)[0], "heading:lyrics");
  });

  test("a lyric phrase puts Lyrics immediately after the top result (#2526)", () => {
    assert.equal(namesTopResult(found, null, "under a pink moon"), false);
    const rows = resultRows(
      found,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      lyricHits(1),
      false,
      "under a pink moon",
    );
    assert.deepEqual(keys(rows).slice(0, 3), ["heading:top", "top:artist:9", "heading:lyrics"]);
  });
});

describe("the song a query names is the top result (#1813)", () => {
  const librarySong = (id: number, title: string, artist: string): SearchHit => {
    const song = { id, title, artist, album: "Album" } as SongRow;
    return { kind: "song", name: title, also: [artist, "Album"], song };
  };
  const streamed = (videoId: string, title: string, artist: string): NativeYtSong => ({
    videoId,
    title,
    artists: [artist],
    album: null,
    albumId: null,
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
  });
  const ytView = (
    songs: NativeYtSong[],
    namedInLibrary: NativeYtSong | null = null,
  ): YtSectionView<NativeYtSong> => ({
    songs,
    artists: [],
    albums: [],
    playlists: [],
    top: songs[0] === undefined ? null : { kind: "song", song: songs[0] },
    namedInLibrary,
    note: null,
    loading: false,
    integrated: true,
  });
  const placedOf = (songs: NativeYtSong[]): PlacedYtSongs => ({
    songs: songs.map((song) => ({ source: "stream" as const, song })),
    rowOf: new Map(songs.map((song, at) => [song.videoId, at])),
  });
  const keys = (rows: ReturnType<typeof resultRows>): string[] => rows.map((row) => row.key);
  const lovers: SearchHit = {
    kind: "artist",
    name: "Love Is Blind",
    artist: { id: 9, name: "Love Is Blind" },
  } as SearchHit;

  test(`"love is blind": YT Music's song is on top, above the Library's artist, and Lyrics follow Songs`, () => {
    const library: SearchResults<SearchHit> = {
      top: lovers,
      groups: [{ kind: "artist", items: [lovers], total: 1 }],
    };
    const blind = streamed("blind", "Love Is Blind", "Eve");
    const kiss = streamed("kiss", "Love Is Blind", "Kiss");
    const yt = ytView([blind, kiss]);
    assert.equal(namesTopResult(library, yt, "love is blind"), true);
    const rows = resultRows(
      library,
      new Set(),
      yt,
      placedOf([blind, kiss]),
      null,
      "en",
      lyricHits(1),
      false,
      "love is blind",
    );
    assert.deepEqual(keys(rows).slice(0, 2), ["heading:top", "top:yt:blind"]);
    const songs = keys(rows).indexOf("heading:song");
    assert.ok(songs >= 0 && keys(rows).indexOf("heading:lyrics") > songs);
  });

  test("the Library's lyric video gives way to YouTube Music's original", () => {
    const lyricVideo = librarySong(1, "Skyfall (Official Lyric Video)", "Adele");
    const library: SearchResults<SearchHit> = {
      top: lyricVideo,
      groups: [{ kind: "song", items: [lyricVideo], total: 1 }],
    };
    const original = streamed("skyfall", "Skyfall", "Adele");
    const rows = resultRows(
      library,
      new Set(),
      ytView([original]),
      placedOf([original]),
      null,
      "en",
      [],
      false,
      "skyfall adele",
    );
    assert.deepEqual(keys(rows).slice(0, 2), ["heading:top", "top:yt:skyfall"]);
  });

  test("YT Music's named song the Library has puts the Library's copy on top", () => {
    const fans: SearchHit = {
      kind: "artist",
      name: "Skyfall Adele Fans",
      artist: { id: 3, name: "Skyfall Adele Fans" },
    } as SearchHit;
    const found: SearchResults<SearchHit> = {
      top: fans,
      groups: [{ kind: "artist", items: [fans], total: 1 }],
    };
    const copy = {
      id: 7,
      title: "Skyfall (From 007)",
      artist: "ADELE",
      album: "Skyfall",
    } as SongRow;
    const ranked = namedSongOnTop(found, "skyfall adele", copy);
    assert.equal(ranked.top?.kind, "song");
    assert.equal(ranked.top?.kind === "song" ? ranked.top.song : null, copy);
    const yt = { ...ytView([]), namedInLibrary: streamed("mine", "Skyfall", "Adele") };
    assert.equal(namesTopResult(ranked, yt, "skyfall adele"), true);
    const rows = resultRows(
      ranked,
      new Set(),
      yt,
      noPlaced,
      null,
      "en",
      [],
      false,
      "skyfall adele",
    );
    assert.deepEqual(keys(rows).slice(0, 2), ["heading:top", "top:song:7"]);
    // The Library's own original stays on top.
    const own = librarySong(8, "Skyfall", "Adele");
    const withOwn: SearchResults<SearchHit> = {
      top: own,
      groups: [{ kind: "song", items: [own], total: 1 }],
    };
    assert.equal(namedSongOnTop(withOwn, "skyfall adele", copy).top, own);
  });
});

describe("review fixes for Search's pills (#1812)", () => {
  const librarySong = (id: number, title: string, artist: string): SearchHit => {
    const song = { id, title, artist, album: "Album", durationMs: 200_000 } as SongRow;
    return { kind: "song", name: title, also: [artist, "Album"], song };
  };
  const streamed = (videoId: string, title: string, artist: string): NativeYtSong => ({
    videoId,
    title,
    artists: [artist],
    album: null,
    albumId: null,
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
  });
  const ytNaming = (named: NativeYtSong): YtSectionView<NativeYtSong> => ({
    songs: [],
    artists: [],
    albums: [],
    playlists: [],
    top: null,
    namedInLibrary: named,
    note: null,
    loading: false,
    integrated: true,
  });

  test("an online match to a download keeps the verse and time on the lead", () => {
    const query = "i can wait for you at the bottom";
    const song = {
      id: 7,
      title: "Just Pretend",
      artist: "Bad Omens",
      album: "Album",
      path: "song.mp3",
      durationMs: 200_000,
    } as SongRow;
    const yt = ytNaming(streamed("mine", song.title, song.artist));
    const hit: LocalLyricsHit = {
      source: "library",
      song,
      line: query,
      ranges: [{ start: 0, end: query.length }],
      timeMs: 72000,
    };
    const show = (q: string, online: typeof yt | null) =>
      resultRows(
        namedSongOnTop(empty, q, online ? song : null),
        new Set(),
        online,
        noPlaced,
        null,
        "en",
        [hit],
        false,
        q,
      );
    for (const answer of [null, yt]) {
      const rows = show(query, answer);
      assert.deepEqual(
        rows.map((row) => row.key),
        ["heading:top", "top:song:7", "top:lyric:7"],
      );
      assert.equal(rows.find((row) => row.type === "lyric")?.hit.timeMs, 72000);
    }
    assert.deepEqual(
      show("just pretend", yt).map((row) => row.key),
      ["heading:top", "top:song:7"],
    );
  });

  test("a top result that isn't the Library's copy of YT Music's named song names no song", () => {
    // The copy isn't on top yet (the finder isn't ready): the query stays a lyric phrase.
    const other = librarySong(1, "Set Fire to the Rain", "Adele");
    const found: SearchResults<SearchHit> = {
      top: other,
      groups: [{ kind: "song", items: [other], total: 1 }],
    };
    const yt = ytNaming(streamed("hello", "Hello", "Adele"));
    assert.equal(namesTopResult(found, yt, "hello from the other side"), false);
  });

  test("the Library's copy on top names the song even when its title differs", () => {
    const copy = librarySong(2, "Hello [Live at the Royal Albert Hall]", "ADELE");
    const found: SearchResults<SearchHit> = {
      top: copy,
      groups: [{ kind: "song", items: [copy], total: 1 }],
    };
    const yt = ytNaming(streamed("hello", "Hello (Live at the Royal Albert Hall)", "Adele"));
    assert.equal(namesTopResult(found, yt, "hello live at the royal albert hall"), true);
    // A partial match from the provider alone cannot suppress a lyric search.
    assert.equal(namesTopResult(found, yt, "hello live at royal albert hall"), false);
  });

  test("the Library's copy put on top joins the Songs group and its count", () => {
    const copy = { id: 7, title: "Skyfall", artist: "Adele", album: "Skyfall" } as SongRow;
    const fans: SearchHit = {
      kind: "artist",
      name: "Skyfall Adele Fans",
      artist: { id: 3, name: "Skyfall Adele Fans" },
    } as SearchHit;
    const noSongs: SearchResults<SearchHit> = {
      top: fans,
      groups: [{ kind: "artist", items: [fans], total: 1 }],
    };
    const ranked = namedSongOnTop(noSongs, "skyfall adele", copy);
    assert.deepEqual(
      songResults(ranked).map((song) => song.id),
      [7],
    );
    assert.equal(ranked.groups.find((group) => group.kind === "song")?.total, 1);
    const other = librarySong(1, "Skyfall Adele Fans Choir", "Choir");
    const withSongs: SearchResults<SearchHit> = {
      top: fans,
      groups: [{ kind: "song", items: [other], total: 1 }],
    };
    const withCopy = namedSongOnTop(withSongs, "skyfall adele", copy);
    assert.deepEqual(
      songResults(withCopy).map((song) => song.id),
      [1, 7],
    );
    assert.equal(withCopy.groups.find((group) => group.kind === "song")?.total, 2);
    const parts = songParts(withCopy, [], "skyfall adele");
    assert.equal(searchFilterCounts(withCopy, null, parts).songs, 2);
  });
});

describe("Search's filter pills (#1815)", () => {
  const librarySong = (id: number, title: string, artist: string): SearchHit => {
    const song = { id, title, artist, album: "Album" } as SongRow;
    return { kind: "song", name: title, also: [artist, "Album"], song };
  };
  const streamed = (videoId: string, title: string, artist: string): NativeYtSong => ({
    videoId,
    title,
    artists: [artist],
    album: null,
    albumId: null,
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
  });
  const placedOf = (songs: NativeYtSong[]): PlacedYtSongs => ({
    songs: songs.map((song) => ({ source: "stream" as const, song })),
    rowOf: new Map(songs.map((song, at) => [song.videoId, at])),
  });
  const ytView = (songs: NativeYtSong[]): YtSectionView<NativeYtSong> => ({
    songs,
    artists: [{ browseId: "adele", name: "Adele" } as YtArtistCandidate],
    albums: [],
    playlists: [],
    top: songs[0] === undefined ? null : { kind: "song", song: songs[0] },
    namedInLibrary: null,
    note: null,
    loading: false,
    integrated: true,
  });
  const keys = (rows: ReturnType<typeof resultRows>): string[] => rows.map((row) => row.key);
  const original = streamed("orig", "Skyfall", "Adele");
  const lyricVideo = streamed("lyric", "Skyfall (Official Lyric Video)", "Adele");
  const karaoke = streamed("karaoke", "Skyfall (Karaoke)", "Sing King");
  const slowed = librarySong(1, "Skyfall (Slowed)", "Elivator");
  const library: SearchResults<SearchHit> = {
    top: slowed,
    groups: [{ kind: "song", items: [slowed], total: 1 }],
  };
  const found = [lyricVideo, original, karaoke];
  const yt = ytView(found);
  const placed = placedOf(found);
  const rows = (query: string, sections: Parameters<typeof resultRows>[11] = []) =>
    keys(
      resultRows(library, new Set(), yt, placed, null, "en", [], false, query, [], null, sections),
    );

  test("without pills, YT Music's covers & remixes are hidden; the Library's show", () => {
    const shown = rows("skyfall");
    assert.ok(shown.includes("top:song:1"));
    assert.ok(shown.includes("yt:orig"));
    assert.ok(!shown.includes("yt:lyric"));
    assert.ok(!shown.includes("yt:karaoke"));
    // A query asking for a version shows them.
    assert.ok(rows("skyfall karaoke").includes("yt:karaoke"));
  });

  test("YT Music's hidden cover isn't the top result", () => {
    const shown = rows("skyfall adele");
    assert.ok(!shown.includes("top:yt:lyric"));
  });

  test("pills count each section's results", () => {
    const parts = songParts(library, placed.songs, "skyfall");
    assert.deepEqual(searchFilterCounts(library, yt, parts), {
      songs: 2,
      coversAndRemixes: 3,
      albums: 0,
      artists: 1,
      lyrics: 0,
    });
  });

  test("pills on give their sections in order, in full, with no top result", () => {
    assert.deepEqual(rows("skyfall", ["songs", "artists"]), [
      "heading:song",
      "song:1",
      "yt:orig",
      "heading:artist",
      "yt-artist:adele",
    ]);
    assert.deepEqual(rows("skyfall", ["coversAndRemixes"]), [
      "heading:coversAndRemixes",
      "covers:song:1",
      "covers:yt:lyric",
      "covers:yt:karaoke",
    ]);
  });
});

describe("Search's search key (#1953)", () => {
  const hitOf = (id: number, title: string): SearchHit => {
    const song = { id, title, artist: "Massive Attack", album: "Mezzanine" } as SongRow;
    return { kind: "song", name: title, also: [song.artist, song.album], song };
  };
  const teardrop = hitOf(1, "Teardrop");
  const angel = hitOf(2, "Angel");
  const results: SearchResults<SearchHit> = {
    top: teardrop,
    groups: [{ kind: "song", items: [teardrop, angel], total: 2 }],
  };
  const keyRow = (rows: ReturnType<typeof resultRows>) =>
    searchKeyRow({
      typed: "tear",
      resultsFor: "tear",
      rows,
      kindOf: searchKeyKind,
      selecting: false,
    });

  test("takes the top result, under its section head", () => {
    const rows = resultRows(results, new Set(), null, noPlaced, null, "en", [], false, "tear");
    const row = keyRow(rows);
    assert.equal(row?.type, "hit");
    assert.equal(row?.type === "hit" ? row.hit : null, teardrop);
    assert.equal(row?.type === "hit" ? row.top : null, true);
  });

  test("takes a lyric when Lyrics is the first section shown", () => {
    const rows = resultRows(
      empty,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      lyricHits(2),
      false,
      "tear",
    );
    assert.equal(keyRow(rows)?.type, "lyric");
  });

  test("takes nothing while online results are still loading and nothing else is found", () => {
    const loading: YtSectionView<NativeYtSong> = {
      songs: [],
      artists: [],
      albums: [],
      playlists: [],
      top: null,
      namedInLibrary: null,
      note: null,
      loading: true,
      integrated: true,
    };
    const rows = [
      ...resultRows(empty, new Set(), loading, noPlaced, null, "en", [], false, "tear"),
      ...ytFooterRows(loading, "en"),
    ];
    assert.equal(keyRow(rows), null);
  });
});

describe("a lone song that is the top result shows once (#2372)", () => {
  const librarySong = (id: number, title: string): SearchHit => {
    const song = { id, title, artist: "Mick Gordon", album: "Doom Eternal OST" } as SongRow;
    return { kind: "song", name: title, also: ["Mick Gordon", "Doom Eternal OST"], song };
  };
  const streamed = (videoId: string, title: string): NativeYtSong => ({
    videoId,
    title,
    artists: ["Mick Gordon"],
    album: null,
    albumId: null,
    durationMs: 412_000,
    artworkUrl: null,
    explicit: false,
  });
  const placedOf = (songs: NativeYtSong[]): PlacedYtSongs => ({
    songs: songs.map((song) => ({ source: "stream" as const, song })),
    rowOf: new Map(songs.map((song, at) => [song.videoId, at])),
  });
  const ytView = (songs: NativeYtSong[], loading = false): YtSectionView<NativeYtSong> => ({
    songs,
    artists: [],
    albums: [],
    playlists: [],
    top: songs[0] === undefined ? null : { kind: "song", song: songs[0] },
    namedInLibrary: null,
    note: null,
    loading,
    integrated: true,
  });
  const keys = (rows: ReturnType<typeof resultRows>): string[] => rows.map((row) => row.key);
  const query = "the only thing they fear is you";
  const doom = librarySong(1, "The Only Thing They Fear Is You (Mick Gordon) [Doom Eternal Theme]");
  const lone: SearchResults<SearchHit> = {
    top: doom,
    groups: [{ kind: "song", items: [doom], total: 1 }],
  };
  const rows = (
    results: SearchResults<SearchHit>,
    yt: YtSectionView<NativeYtSong> | null = null,
    placed: PlacedYtSongs = noPlaced,
    sections: Parameters<typeof resultRows>[11] = [],
  ) => resultRows(results, new Set(), yt, placed, null, "en", [], false, query, [], null, sections);

  test("the song equal to the top result shows once, as its lead, and Songs goes", () => {
    const shown = rows(lone);
    assert.deepEqual(keys(shown), ["heading:top", "top:song:1"]);
    const top = shown[1];
    assert.ok(top?.type === "hit" && top.lead === true);
  });

  test("only the head right under the lead sits closer to it (#2675)", () => {
    const playlist: SearchHit = { kind: "playlist", name: "Doom", playlist: { id: 1 } as never };
    const playlists = { kind: "playlist" as const, items: [playlist], total: 1 };
    const close = (results: SearchResults<SearchHit>) =>
      rows(results).flatMap((row) => (row.type === "heading" && row.underLead ? [row.key] : []));
    assert.deepEqual(close({ top: doom, groups: [...lone.groups, playlists] }), [
      "heading:playlist",
    ]);
    assert.deepEqual(close({ top: playlist, groups: [playlists, ...lone.groups] }), []);
  });

  test("a lone song that isn't the top result keeps Songs", () => {
    const other = librarySong(2, "BFG Division");
    const shown = rows({ top: doom, groups: [{ kind: "song", items: [other], total: 1 }] });
    assert.deepEqual(keys(shown), ["heading:top", "top:song:1", "heading:song", "song:2"]);
  });

  test("the synced lyric becomes the lead and the remaining song count excludes it", () => {
    const song = {
      id: 2,
      title: "Just Pretend",
      artist: "Bad Omens",
      album: "Album",
      path: "song.mp3",
    } as SongRow;
    const lyric: LocalLyricsHit = {
      source: "library",
      song,
      line: "I can wait for you at the bottom",
      ranges: [{ start: 0, end: 31 }],
      timeMs: 72000,
    };
    const match: SearchHit = { kind: "song", song, name: song.title, also: [] };
    const results = {
      top: doom,
      groups: [{ kind: "song" as const, items: [doom, match], total: 2 }],
    };
    const show = (sections: Parameters<typeof resultRows>[11] = []) =>
      resultRows(
        results,
        new Set(),
        null,
        noPlaced,
        null,
        "en",
        [lyric],
        false,
        lyric.line,
        [],
        null,
        sections,
      );
    assert.deepEqual(keys(show()), [
      "heading:top",
      "top:song:2",
      "top:lyric:2",
      "heading:song",
      "song:1",
    ]);
    assert.deepEqual(keys(show(["songs", "lyrics"])), [
      "heading:song",
      "song:1",
      "heading:lyrics",
      "lyrics:2",
    ]);
    assert.deepEqual(keys(show(["songs"])), ["heading:song", "song:1", "song:2"]);
    const short = searchLayout(
      results,
      new Set(),
      null,
      noPlaced,
      null,
      "en",
      [lyric],
      false,
      "can wait",
    );
    assert.deepEqual(keys(short.selectable), ["top:song:1", "song:2"]);
    const heading = show()[3];
    assert.ok(heading?.type === "heading" && heading.label === "Songs \u00b7 1");
    const plain = { ...lyric, timeMs: null };
    const withTop = { ...results, top: match };
    const forQuery = (q: string) =>
      resultRows(withTop, new Set(), null, noPlaced, null, "en", [plain], false, q);
    assert.deepEqual(keys(forQuery(lyric.line)), keys(show()));
    assert.deepEqual(keys(forQuery("just pretend")), [
      "heading:top",
      "top:song:2",
      "heading:song",
      "song:1",
    ]);
  });

  test("several songs keep only the other versions in Songs", () => {
    const other = librarySong(2, "The Only Thing They Fear Is You (Live)");
    const shown = rows({ top: doom, groups: [{ kind: "song", items: [doom, other], total: 2 }] });
    assert.deepEqual(keys(shown), ["heading:top", "top:song:1", "heading:song", "song:2"]);
  });

  test("filtered searches keep the full list", () => {
    const shown = rows(lone, null, noPlaced, ["songs"]);
    assert.deepEqual(keys(shown), ["heading:song", "song:1"]);
  });

  test("YT Music's lone song on top shows once too", () => {
    const theme = streamed("doom", "The Only Thing They Fear Is You");
    const shown = rows(empty, ytView([theme]), placedOf([theme]));
    assert.deepEqual(keys(shown), ["heading:top", "top:yt:doom"]);
  });

  test("songs found online later keep the lead in place and show in Songs under it", () => {
    assert.equal(rows(lone, ytView([], true))[1]?.key, "top:song:1");
    const late = streamed("live", "The Only Thing They Fear Is You (Mick Gordon)");
    const arrived = rows(lone, ytView([late]), placedOf([late]));
    assert.deepEqual(keys(arrived).slice(0, 2), ["heading:top", "top:song:1"]);
    const top = arrived[1];
    assert.ok(top?.type === "hit" && top.lead === true);
    assert.ok(keys(arrived).includes("heading:song"));
    assert.ok(!keys(arrived).includes("song:1"));
  });
});

describe("a query one letter off (#2882)", () => {
  const query = "strange than heaven";
  const streamed: NativeYtSong = {
    videoId: "heaven",
    title: "Stranger Than Heaven",
    artists: ["Snoop Dogg"],
    album: null,
    albumId: null,
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
  };
  const album = {
    kind: "album" as const,
    browseId: "MPRE1",
    title: "Stranger Than Heaven",
    artists: ["Bryson Spice"],
    year: null,
    artworkUrl: null,
  };
  const view = (over: Partial<YtSectionView<NativeYtSong>>): YtSectionView<NativeYtSong> => ({
    songs: [],
    artists: [],
    albums: [],
    playlists: [],
    top: null,
    namedInLibrary: null,
    note: null,
    loading: false,
    integrated: true,
    ...over,
  });

  test("names the song or the album on top, so it isn't a lyric phrase", () => {
    assert.equal(
      namesTopResult(
        empty,
        view({ songs: [streamed], top: { kind: "song", song: streamed } }),
        query,
      ),
      true,
    );
    assert.equal(
      namesTopResult(empty, view({ albums: [album], top: { kind: "album", album } }), query),
      true,
    );
    assert.equal(
      namesTopResult(
        empty,
        view({ albums: [album], top: { kind: "album", album } }),
        "hello darkness my old friend",
      ),
      false,
    );
  });

  test("a near name leaves a Library album called exactly that on top", () => {
    const own = {
      kind: "album",
      name: "Strange Than Heaven",
      also: [],
      album: { id: 1, title: "Strange Than Heaven", albumArtist: "Someone" },
    } as unknown as SearchHit;
    const results = { top: own, groups: [{ kind: "album" as const, items: [own], total: 1 }] };
    const rows = resultRows(
      results,
      new Set(),
      view({ songs: [streamed], top: { kind: "song", song: streamed } }),
      { songs: [{ source: "stream", song: streamed }], rowOf: new Map([["heaven", 0]]) },
      null,
      "en",
      [],
      false,
      query,
    );
    assert.equal(rows[1]?.key, "top:album:1");
  });

  test("a near Library song gives way to YT Music's album called exactly that", () => {
    const song = { id: 3, title: "Stranger Than Heaven", artist: "Snoop Dogg", album: "" };
    const own = { kind: "song", name: song.title, also: [], song } as unknown as SearchHit;
    const results = { top: own, groups: [{ kind: "song" as const, items: [own], total: 1 }] };
    const exact = { ...album, title: "Strange Than Heaven" };
    const yt = view({ albums: [exact], top: { kind: "album", album: exact } });
    const rows = resultRows(results, new Set(), yt, noPlaced, null, "en", [], false, query);
    assert.equal(rows[1]?.type, "ytAlbum");
    assert.ok(rows.some((row) => row.key === "song:3"));
    assert.equal(namesTopResult(results, yt, query), true);
  });

  test("Genius's title matches and songs already shown aren't looked up", () => {
    const [phrase, title] = geniusHits(2);
    const hits = [phrase!, { ...title!, title: "STRANGER THAN HEAVEN", artist: "Lorien" }];
    const ids = (songsShown: boolean, placed: PlacedYtSongs["songs"] = []) =>
      geniusCandidates(query, hits, empty, placed, [], songsShown).map((hit) => hit.id);
    assert.deepEqual(ids(true), [1]);
    const shown = { ...streamed, title: "Genius song 1", artists: ["Artist"] };
    assert.deepEqual(ids(true, [{ source: "stream", song: shown }]), []);
    assert.deepEqual(ids(false, [{ source: "stream", song: shown }]), [1]);
  });

  test("Show all has no count while songs wait to be looked up", () => {
    const layout = (expanded: boolean) =>
      searchLayout(
        empty,
        new Set(),
        null,
        noPlaced,
        null,
        "en",
        [],
        expanded,
        "one two three",
        geniusHits(2),
        null,
        [],
        undefined,
        true,
        true,
      ).rows;
    const last = layout(false).at(-1);
    assert.equal(last?.type === "moreLyrics" ? last.total : undefined, null);
    assert.equal(
      layout(true).some((row) => row.type === "moreLyrics"),
      false,
    );
  });
});
