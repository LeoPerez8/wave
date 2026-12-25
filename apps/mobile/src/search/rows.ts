import {
  catalogueOf,
  formatNumber,
  foundByLyrics,
  GENIUS_LYRICS_SEARCH_PREVIEW,
  isAskedVersion,
  isLyricPhraseQuery,
  isQueryName,
  joinArtists,
  queryNamesTitle,
  queryNamesTitleOrNearly,
  queryNearlyNamesTitle,
  recordingMatches,
  namedTopSource,
  searchKindOrder,
  searchLeadSong,
  searchSongGroups,
  lyricResultTime,
  searchSongParts,
  topNamedSong,
  uniqueGeniusLyricsHits,
  type AppLanguage,
  type NamedSong,
  type SearchFilter,
  type SearchFilterCounts,
  type SearchKeyRowKind,
} from "@wave/core";
import type {
  DiscoverSong,
  MixedSong,
  SearchEntry,
  SearchGroup,
  SearchKind,
  SearchResults,
  SongsInPlace,
  GeniusLyricsHit,
  YtArtistAlbum,
  YtArtistCandidate,
  YtCommunityPlaylist,
  YtOnlineBlock,
  YtSearchTop,
  YtSectionNote,
  YtSectionView,
} from "@wave/core";

import type { SongRow } from "@wave/client";
import type { NativeYtSong } from "@/native/waveYtMusic";

import type { SearchHit } from "./searchIndex";
import type { LocalLyricsHit } from "./lyricsSearch";
import type { TopArtistSongs } from "./topArtistSongs";

/** A song result: the Library's, or one YT Music found that the Library lacks. */
export type ResultSong = MixedSong<NativeYtSong, SongRow>;

/**
 * A song YT Music found, in its place among them (Core's `songsInPlace`):
 * streamed, or the Library's file once its download finished.
 */
type PlacedYtSong = DiscoverSong<NativeYtSong, SongRow>;

/** YT Music's songs in their places, and the row each plays from (Core's `songsInPlace`). */
export type PlacedYtSongs = Pick<SongsInPlace<NativeYtSong, SongRow, number>, "songs" | "rowOf">;

/** One row of the results list: a section head, a result, or a group's "Show all". */
export type ResultRow =
  | {
      readonly type: "heading";
      readonly key: string;
      readonly label: string;
      /** It follows the lead song, which sits closer to the next section (#2675). */
      readonly underLead?: true;
    }
  | {
      readonly type: "lyric";
      readonly lead?: true;
      readonly key: string;
      readonly hit: LocalLyricsHit;
    }
  | { readonly type: "geniusLyric"; readonly key: string; readonly hit: GeniusLyricsHit }
  | {
      readonly type: "geniusState";
      readonly key: string;
      readonly status: "signedOut" | "offline" | "failed";
    }
  /** Lyrics' "Show all"; [total] is null while songs Genius found are still to be looked up. */
  | { readonly type: "moreLyrics"; readonly key: string; readonly total: number | null }
  | {
      readonly type: "hit";
      readonly key: string;
      readonly hit: SearchHit;
      /** The top result says what type it is. */
      readonly top: boolean;
      /**
       * For the top-hit Library artist with Online: their song count with the
       * online songs the Library lacks (`useTopArtistSongs`); null: the Library's.
       */
      readonly artistSongs: number | null;
      /** The Top Result is a song, shown once (Core's `searchLeadSong`, #2372). */
      readonly lead?: true;
    }
  | {
      readonly type: "more";
      readonly key: string;
      readonly kind: SearchKind;
      readonly total: number;
    }
  | {
      readonly type: "capped";
      readonly key: string;
      readonly shown: number;
      readonly total: number;
    }
  | {
      readonly type: "ytSong";
      readonly key: string;
      readonly song: NativeYtSong;
      readonly top: boolean;
      /** The Top Result is a song, shown once (Core's `searchLeadSong`, #2372). */
      readonly lead?: true;
    }
  /** An artist YT Music found that the Library lacks: opens their YouTube Music artist page. */
  | {
      readonly type: "ytArtist";
      readonly key: string;
      readonly artist: YtArtistCandidate;
      readonly top: boolean;
    }
  /** An album YT Music found that the Library lacks: opens its YT Music album page. */
  | {
      readonly type: "ytAlbum";
      readonly key: string;
      readonly album: YtArtistAlbum;
      readonly top: boolean;
    }
  /** A community playlist YT Music found: opens its YT Music playlist page. */
  | { readonly type: "ytPlaylist"; readonly key: string; readonly playlist: YtCommunityPlaylist }
  /** A quiet line in place of results: nothing in the library, YT Music offline… */
  | { readonly type: "note"; readonly key: string; readonly text: string }
  /** Skeleton rows where online results will go, while they load. */
  | { readonly type: "skeleton"; readonly key: string };

/** The most results of one type the search returns. */
export const RESULT_LIMIT = 200;

/** Rows a group shows before "Show all". */
const PREVIEW: Readonly<Record<SearchKind, number>> = {
  artist: 4,
  album: 4,
  song: 8,
  playlist: 4,
  genre: 4,
};
const LYRIC_PREVIEW = 5;

/** What Genius adds to Lyrics: the songs found to play, whether more wait to be looked up, or why none. */
interface OnlineLyrics {
  readonly hits: readonly GeniusLyricsHit[];
  readonly more: boolean;
  readonly status: "signedOut" | "offline" | "failed" | null;
}

const NO_ONLINE_LYRICS: OnlineLyrics = { hits: [], more: false, status: null };

const lyricRows = (
  hits: readonly LocalLyricsHit[],
  { hits: geniusHits, more, status: onlineStatus }: OnlineLyrics,
  expanded: boolean,
  language: AppLanguage,
  section: "lyrics" | "lyricsOnline" = "lyrics",
): ResultRow[] => {
  if (hits.length === 0 && geniusHits.length === 0 && onlineStatus === null) return [];
  const shown = expanded ? hits : hits.slice(0, LYRIC_PREVIEW);
  const shownGenius = expanded ? geniusHits : geniusHits.slice(0, GENIUS_LYRICS_SEARCH_PREVIEW);
  const total = hits.length + geniusHits.length;
  return [
    {
      type: "heading",
      key: `heading:${section}`,
      label: `${catalogueOf(language).playbackText[section === "lyrics" ? "lyricsSearchSection" : "lyricsOnline"]} · ${formatNumber(language, total)}`,
    },
    ...shown.map((hit) => ({
      type: "lyric" as const,
      key: hit.source === "library" ? `lyrics:${hit.song.id}` : `lyrics:yt:${hit.song.videoId}`,
      hit,
    })),
    ...shownGenius.map((hit) => ({
      type: "geniusLyric" as const,
      key: `genius-lyrics:${hit.id}`,
      hit,
    })),
    ...(onlineStatus === null
      ? []
      : [
          {
            type: "geniusState" as const,
            key: `genius-state:${onlineStatus}`,
            status: onlineStatus,
          },
        ]),
    ...(shown.length < hits.length || shownGenius.length < geniusHits.length || (more && !expanded)
      ? [{ type: "moreLyrics" as const, key: `more:${section}`, total: more ? null : total }]
      : []),
  ];
};

const labels = (language: AppLanguage): Readonly<Record<SearchKind, string>> => ({
  artist: catalogueOf(language).playbackText.artists,
  album: catalogueOf(language).playbackText.albums,
  song: catalogueOf(language).playbackText.songs,
  playlist: catalogueOf(language).playbackText.playlists,
  genre: catalogueOf(language).playbackText.genres,
});

const songHit = (song: SongRow): SearchHit => ({
  kind: "song",
  name: song.title,
  also: [song.artist, song.album],
  song,
});

const hitId = (hit: SearchHit): number => {
  switch (hit.kind) {
    case "artist":
      return hit.artist.id;
    case "album":
      return hit.album.id;
    case "song":
      return hit.song.id;
    case "playlist":
      return hit.playlist.id;
    case "genre":
      return hit.genre.id;
  }
};

const hitKey = (hit: SearchHit): string => `${hit.kind}:${hitId(hit)}`;

const songsOf = (hits: readonly SearchHit[]): SongRow[] =>
  hits.flatMap((hit) => (hit.kind === "song" ? [hit.song] : []));

/** The song results, in the order search ranks them. */
export const songResults = (results: SearchResults<SearchHit>): SongRow[] =>
  songsOf(results.groups.find((group) => group.kind === "song")?.items ?? []);

/** A Library song as naming it by its title compares it (Core's `queryNamesTitle`). */
const namedLibrarySong = (song: SongRow): NamedSong => ({
  title: song.title,
  artists: [song.artist],
});

/**
 * [results] with the Library song [query] names by its title as the top result (Core's
 * `topNamedSong`: the first original track, unless the query asks for a version; #1470, #1813).
 * [libraryCopy] is the Library's copy of the best song YT Music found (its
 * `namedInLibrary`): on top when the Library's own songs have no original the query names, and
 * in the Songs group (and its count) when search didn't list it there. Without a Library copy,
 * a query naming no song leaves the results unchanged.
 */
export const namedSongOnTop = (
  results: SearchResults<SearchHit>,
  query: string,
  libraryCopy: SongRow | null = null,
): SearchResults<SearchHit> => {
  const songs = results.groups.find((group) => group.kind === "song")?.items ?? [];
  const describe = (hit: SearchHit): NamedSong =>
    hit.kind === "song" ? namedLibrarySong(hit.song) : { title: "", artists: [] };
  const named = topNamedSong(query, songs, describe, () => results.top?.name ?? null);
  // What is called exactly what was typed stays over a copy named a letter off, or not at all.
  const exactTop = results.top !== null && isQueryName(query, results.top.name);
  if (libraryCopy !== null && exactTop && !queryNamesTitle(query, namedLibrarySong(libraryCopy)))
    return results;
  if (libraryCopy !== null && (named === null || !isAskedVersion(query, describe(named)))) {
    const listed = songs.find((hit) => hit.kind === "song" && hit.song.id === libraryCopy.id);
    if (listed !== undefined) return listed === results.top ? results : { ...results, top: listed };
    // Past the results' limit or not matched: it joins the group, counted unless it's capped.
    const top = songHit(libraryCopy);
    const group = results.groups.find((each) => each.kind === "song");
    const groups =
      group === undefined
        ? [...results.groups, { kind: "song" as const, items: [top], total: 1 }]
        : results.groups.map((each) =>
            each === group
              ? {
                  ...each,
                  items: [...each.items, top],
                  total: each.items.length < each.total ? each.total : each.total + 1,
                }
              : each,
          );
    return { top, groups };
  }
  return named === null || named === results.top ? results : { ...results, top: named };
};

/**
 * Whether YT Music's top album or artist is called exactly what was typed while the Library's top
 * song is only a letter off: the exact name is on top then (#2882).
 */
const exactOnlineTop = (
  results: SearchResults<SearchHit>,
  yt: YtSectionView<NativeYtSong> | null,
  query: string,
): boolean => {
  const ytTop = yt?.top ?? null;
  if (ytTop === null || ytTop.kind === "song" || results.top?.kind !== "song") return false;
  const name = ytTop.kind === "album" ? ytTop.album.title : ytTop.artist.name;
  const own = namedLibrarySong(results.top.song);
  return (
    isQueryName(query, name) && !queryNamesTitle(query, own) && queryNearlyNamesTitle(query, own)
  );
};

/**
 * Whose song the query names is on top (Core's `namedTopSource`): the Library's song on top,
 * else YT Music's; the Library's too when the song on top is its copy of YT Music's named song,
 * which `namedSongOnTop` puts there. Null when the top result names no song.
 */
const topNamedBy = (
  results: SearchResults<SearchHit>,
  yt: YtSectionView<NativeYtSong> | null,
  query: string,
): "library" | "yt" | null => {
  if (exactOnlineTop(results, yt, query)) return null;
  const top = results.top?.kind === "song" ? results.top.song : null;
  const namedInLibrary = yt?.namedInLibrary ?? null;
  // namedInLibrary also holds the best online match for a lyric phrase (#2006).
  // Matching the recording alone says nothing about whether the query names it.
  if (
    top !== null &&
    namedInLibrary !== null &&
    queryNamesTitleOrNearly(query, namedInLibrary) &&
    recordingMatches(top, namedInLibrary)
  )
    return "library";
  const ytTop = yt?.top?.kind === "song" ? yt.top.song : null;
  const source = namedTopSource(query, top === null ? null : namedLibrarySong(top), ytTop);
  if (source !== "online") return source;
  // A name one letter off never displaces a Library artist or album called exactly that.
  const nearOnly = ytTop !== null && !queryNamesTitle(query, ytTop);
  return nearOnly && results.top !== null && isQueryName(query, results.top.name) ? null : "yt";
};

/** Whether the album on top, when no song is named, is one [query] names by its title. */
const namesTopAlbum = (
  results: SearchResults<SearchHit>,
  yt: YtSectionView<NativeYtSong> | null,
  query: string,
): boolean => {
  const top = exactOnlineTop(results, yt, query) ? null : results.top;
  const ytTop = yt?.top ?? null;
  const album: NamedSong | null =
    top !== null
      ? top.kind === "album"
        ? { title: top.album.title, artists: [top.album.albumArtist] }
        : null
      : ytTop?.kind === "album"
        ? ytTop.album
        : null;
  return album !== null && queryNamesTitleOrNearly(query, album);
};

/**
 * Whether Search's top result is a song or an album [query] names by its title, with or without
 * its artist and maybe one letter off (#1470, #1813, #2882): then the query isn't a lyric phrase,
 * so Lyrics follow Songs and Genius isn't asked.
 */
export const namesTopResult = (
  results: SearchResults<SearchHit>,
  yt: YtSectionView<NativeYtSong> | null,
  query: string,
): boolean => topNamedBy(results, yt, query) !== null || namesTopAlbum(results, yt, query);

/** A song row's track, as Core's `searchLeadSong` compares the Top Result with Songs'. */
const songIdentity = (row: ResultRow): string | null =>
  row.type === "hit" && row.hit.kind === "song"
    ? `library:${row.hit.song.id}`
    : row.type === "ytSong"
      ? `yt:${row.song.videoId}`
      : null;

const lyricIdentity = (hit: LocalLyricsHit): string =>
  hit.source === "library" ? `library:${hit.song.id}` : `yt:${hit.song.videoId}`;

const NO_YT_ARTISTS: readonly YtArtistCandidate[] = [];
const NO_YT_ALBUMS: readonly YtArtistAlbum[] = [];

/** The kinds YT Music adds to, in the order their groups are added when the Library has none. */
const YT_KINDS: readonly SearchKind[] = ["artist", "album", "song"];

const ytArtistRow = (artist: YtArtistCandidate, top: boolean): ResultRow => ({
  type: "ytArtist",
  key: `${top ? "top:" : ""}yt-artist:${artist.browseId}`,
  artist,
  top,
});

const ytAlbumRow = (album: YtArtistAlbum, top: boolean): ResultRow => ({
  type: "ytAlbum",
  key: `${top ? "top:" : ""}yt-album:${album.browseId}`,
  album,
  top,
});

/**
 * The Community playlists shelf: its head with their count, then every one YT
 * Music found, in its order. Nothing when it found none.
 */
const communityPlaylistRows = (
  playlists: readonly YtCommunityPlaylist[],
  language: AppLanguage,
): ResultRow[] =>
  playlists.length === 0
    ? []
    : [
        {
          type: "heading",
          key: "heading:community-playlists",
          label: `${catalogueOf(language).playbackText.communityPlaylists} · ${formatNumber(language, playlists.length)}`,
        },
        ...playlists.map((playlist) => ({
          type: "ytPlaylist" as const,
          key: `yt-playlist:${playlist.playlistId}`,
          playlist,
        })),
      ];

/** A song result as Songs and Covers & remixes list it: the Library's, or one YT Music found. */
export type SongResult =
  | { readonly from: "library"; readonly hit: SearchHit }
  | { readonly from: "yt"; readonly row: PlacedYtSong };

/** Search's song results parted for its Songs and Covers & remixes sections (`songParts`). */
export interface SongParts {
  /** YT Music's songs, in their places, that Songs lists after the Library's. */
  readonly placed: readonly PlacedYtSong[];
  /** Every cover and remix, the Library's then YT Music's, in their order. */
  readonly coversAndRemixes: readonly SongResult[];
}

const describeSongResult = (song: SongResult): NamedSong => {
  if (song.from === "library")
    return song.hit.kind === "song"
      ? namedLibrarySong(song.hit.song)
      : { title: song.hit.name, artists: [] };
  return song.row.source === "library"
    ? namedLibrarySong(song.row.track)
    : { title: song.row.song.title, artists: song.row.song.artists };
};

/**
 * Search's song results parted for Songs and Covers & remixes (Core's `searchSongParts`, #1812):
 * the Library's songs all show in Songs (the user saved them), and YT Music's covers & remixes
 * only when the query asks for a version or finds no original. A YT Music song whose download
 * finished counts as the Library's.
 */
export const songParts = (
  results: SearchResults<SearchHit>,
  placed: readonly PlacedYtSong[],
  query: string,
): SongParts => {
  const all: SongResult[] = [
    ...(results.groups.find((group) => group.kind === "song")?.items ?? []).map(
      (hit): SongResult => ({ from: "library", hit }),
    ),
    ...placed.map((row): SongResult => ({ from: "yt", row })),
  ];
  const parts = searchSongParts(query, all, {
    describe: describeSongResult,
    saved: (song) => song.from === "library" || song.row.source === "library",
  });
  const shown = new Set(parts.songs);
  return {
    placed: all.flatMap((song) => (song.from === "yt" && shown.has(song) ? [song.row] : [])),
    coversAndRemixes: parts.coversAndRemixes,
  };
};

const streamedLookup = (song: NativeYtSong) => ({
  title: song.title,
  artist: joinArtists(song.artists),
  album: song.album,
  durationMs: song.durationMs ?? 0,
});
const lyricSongsOf = (hits: readonly LocalLyricsHit[]) =>
  hits.map((hit) => (hit.source === "library" ? hit.song : streamedLookup(hit.song)));

/**
 * The Genius [hits] worth looking up for [query] (#2882): found by their lyrics rather than their
 * title, and not a song Search already shows in Lyrics or, with [songsShown], in Songs.
 */
export const geniusCandidates = (
  query: string,
  hits: readonly GeniusLyricsHit[],
  results: SearchResults<SearchHit>,
  placed: readonly PlacedYtSong[],
  lyrics: readonly LocalLyricsHit[],
  songsShown: boolean,
): readonly GeniusLyricsHit[] => {
  if (hits.length === 0) return hits;
  const songs = songsShown
    ? [
        ...songResults(results),
        ...songParts(results, placed, query).placed.map((row) =>
          row.source === "library" ? row.track : streamedLookup(row.song),
        ),
      ]
    : [];
  return uniqueGeniusLyricsHits(foundByLyrics(query, hits), [...lyricSongsOf(lyrics), ...songs]);
};

export const playableLineTime = (hit: LocalLyricsHit) =>
  lyricResultTime({
    timeMs: hit.timeMs,
    playable: hit.source === "stream" || hit.song.path !== null,
  });

/**
 * How many results each filter pill's section has for the query (Core's `searchFilterSections`
 * gives a section to those on with some): Songs and Covers & remixes as [parts] split them, the Library's and YT
 * Music's albums and artists, and every lyric hit, Genius's that no local one repeats.
 */
export const searchFilterCounts = (
  results: SearchResults<SearchHit>,
  yt: YtSectionView<NativeYtSong> | null,
  parts: SongParts,
  lyrics: readonly LocalLyricsHit[] = [],
  geniusLyrics: readonly GeniusLyricsHit[] = [],
): SearchFilterCounts => {
  const libraryTotal = (kind: SearchKind): number =>
    results.groups.find((group) => group.kind === kind)?.total ?? 0;
  return {
    songs: libraryTotal("song") + parts.placed.length,
    coversAndRemixes: parts.coversAndRemixes.length,
    albums: libraryTotal("album") + (yt?.albums.length ?? 0),
    artists: libraryTotal("artist") + (yt?.artists.length ?? 0),
    lyrics: lyrics.length + uniqueGeniusLyricsHits(geniusLyrics, lyricSongsOf(lyrics)).length,
  };
};

/** The filter pills' section labels, but Lyrics', whose rows head themselves. */
const filterLabels = (language: AppLanguage): Readonly<Record<SearchFilter, string>> => ({
  songs: catalogueOf(language).playbackText.songs,
  coversAndRemixes: catalogueOf(language).playbackText.coversAndRemixes,
  albums: catalogueOf(language).playbackText.albums,
  artists: catalogueOf(language).playbackText.artists,
  lyrics: catalogueOf(language).playbackText.lyricsSearchSection,
});

/** What each filter pill's section lists from Search's groups. */
const FILTER_KINDS = { songs: "song", albums: "album", artists: "artist" } as const;

/**
 * Lays out results: the top result, then each group with a preview of its best
 * matches and "Show all", the groups ordered by their best match for [query],
 * the Library's or YT Music's (Core's `searchKindOrder`). A group the owner expanded, or
 * the only group, shows everything search returned. The songs, artists and
 * albums YT Music found that the Library lacks ([yt], Core's `ytSectionView`)
 * follow the Library's in the Songs, Artists and Albums groups, making the
 * group when the Library has nothing of its kind; groups count them too. A
 * group nothing in which matches the query (YT Music's artists for a song
 * title) comes after those that match. The
 * top result is the Library's best match, else YT Music's best; YT Music's song
 * the query names by its title (`topNamedBy`) comes before a Library top result
 * that isn't one, or is a version the query didn't ask for, and such a query puts
 * Lyrics after Songs. [placed] are
 * YT Music's songs kept in place for the visit: one whose download finished
 * shows as the Library's song in its row (and [results] leave it out), and
 * one shown as an earlier row's Library file plays from that row.
 * [topArtist] is the top-hit Library artist's merged song count, for their rows.
 * The community playlists YT Music found come last, as a shelf of their own,
 * under Online's quiet line when it has one (`ytFooterRows` then leaves it out).
 * Songs lists [parts]' songs: YT Music's covers & remixes the query didn't ask for are
 * hidden, and none is the top result (#1812). With filter pills on ([sections], Core's
 * `searchFilterSections`), it is one section per pill instead, each its full list, with no
 * top result and no playlists or genres (#1815). A song on top owns its matching line (#2513).
 * Genius's songs ([geniusLyrics], those found to play; [moreGenius] when others wait to be looked
 * up) have no line to show, so they follow Songs, in a section of their own (#2882).
 */
export const searchLayout = (
  results: SearchResults<SearchHit>,
  expanded: ReadonlySet<SearchKind>,
  yt: YtSectionView<NativeYtSong> | null,
  { songs: placed, rowOf }: PlacedYtSongs,
  topArtist: TopArtistSongs | null = null,
  language: AppLanguage = "en",
  lyrics: readonly LocalLyricsHit[] = [],
  lyricsExpanded = false,
  query = "",
  geniusLyrics: readonly GeniusLyricsHit[] = [],
  onlineStatus: "signedOut" | "offline" | "failed" | null = null,
  sections: readonly SearchFilter[] = [],
  parts: SongParts = songParts(results, placed, query),
  currentLines = true,
  moreGenius = false,
) => {
  const rows: ResultRow[] = [];
  const filtered = sections.length > 0;
  const named = topNamedBy(results, yt, query);
  const lyricsFirst = isLyricPhraseQuery(
    query,
    named !== null || namesTopAlbum(results, yt, query),
  );
  const ytArtists = yt?.artists ?? NO_YT_ARTISTS;
  const ytAlbums = yt?.albums ?? NO_YT_ALBUMS;
  const ytSongRow = (song: NativeYtSong, top: boolean): ResultRow => ({
    type: "ytSong",
    key: `${top ? "top:" : ""}yt:${song.videoId}`,
    song,
    top,
  });
  const hitRow = (hit: SearchHit, top: boolean): ResultRow => ({
    type: "hit",
    key: `${top ? "top:" : ""}${hitKey(hit)}`,
    hit,
    top,
    artistSongs:
      hit.kind === "artist" && topArtist?.artistId === hit.artist.id ? topArtist.songs : null,
  });
  const placedRow = (row: PlacedYtSong, top: boolean): ResultRow =>
    row.source === "library" ? hitRow(songHit(row.track), top) : ytSongRow(row.song, top);
  const ytTopRow = (top: YtSearchTop<NativeYtSong>): ResultRow => {
    switch (top.kind) {
      case "artist":
        return ytArtistRow(top.artist, true);
      case "album":
        return ytAlbumRow(top.album, true);
      case "song": {
        const row = placed[rowOf.get(top.song.videoId) ?? -1];
        // YT Music's best is one of the songs shown, so it has a row; if not, its own.
        return row === undefined ? ytSongRow(top.song, true) : placedRow(row, true);
      }
    }
  };
  const ytRows = (kind: SearchKind): ResultRow[] => {
    switch (kind) {
      case "artist":
        return ytArtists.map((artist) => ytArtistRow(artist, false));
      case "album":
        return ytAlbums.map((album) => ytAlbumRow(album, false));
      case "song":
        return parts.placed.map((row) => placedRow(row, false));
      default:
        return [];
    }
  };
  const heading = (key: string, label: string, total: number): ResultRow => ({
    type: "heading",
    key: `heading:${key}`,
    label: `${label} · ${formatNumber(language, total)}`,
  });
  const ytTop = yt?.top ?? null;
  const shownYt = new Set(parts.placed);
  // YT Music's best, unless it's a cover or remix Songs hides: then Songs' first (#1812).
  const ytTopShown = (top: YtSearchTop<NativeYtSong>): ResultRow | null => {
    if (top.kind !== "song") return ytTopRow(top);
    const row = placed[rowOf.get(top.song.videoId) ?? -1];
    if (row === undefined || shownYt.has(row)) return ytTopRow(top);
    const first = parts.placed[0];
    return first === undefined ? null : placedRow(first, true);
  };
  const ytTopResult = ytTop === null ? null : ytTopShown(ytTop);
  const candidate =
    results.top !== null && named !== "yt" && !exactOnlineTop(results, yt, query)
      ? hitRow(results.top, true)
      : ytTopResult;
  const candidateId = candidate === null ? null : songIdentity(candidate);
  const matches = lyrics.map((hit) => ({
    id: lyricIdentity(hit),
    hit,
    timed: playableLineTime(hit) !== null,
  }));
  const leadId = filtered
    ? null
    : searchLeadSong(candidateId, lyricsFirst && currentLines, matches);
  const line =
    currentLines && named === null ? matches.find((match) => match.id === leadId)?.hit : undefined;
  const topResult =
    line === undefined || leadId === candidateId
      ? candidate
      : line.source === "library"
        ? hitRow(songHit(line.song), true)
        : ytSongRow(line.song, true);

  const librarySongs = results.groups.find((group) => group.kind === "song");
  const {
    remaining,
    covers,
    total: songTotal,
    selectable,
  } = searchSongGroups({
    sections,
    phrase: lyricsFirst,
    current: currentLines,
    matches: matches.map((match) => match.id),
    lead: leadId === null ? null : topResult,
    songs: [...(librarySongs?.items ?? []).map((hit) => hitRow(hit, false)), ...ytRows("song")],
    total: (librarySongs?.total ?? 0) + parts.placed.length,
    covers: sections.includes("coversAndRemixes")
      ? parts.coversAndRemixes.map((song) =>
          song.from === "library" ? hitRow(song.hit, false) : placedRow(song.row, false),
        )
      : [],
    identity: songIdentity,
  });
  const groupContent = (kind: SearchKind, group: SearchGroup<SearchHit> | undefined) => {
    if (kind === "song") return { listed: remaining, total: songTotal };
    const extra = ytRows(kind);
    return {
      listed: [...(group?.items ?? []).map((hit) => hitRow(hit, false)), ...extra],
      total: (group?.total ?? 0) + extra.length,
    };
  };
  const lyricParts = () => {
    const shown = selectable;
    const ids = new Set(shown.map(songIdentity));
    const visible = matches.filter((match) => !ids.has(match.id)).map((match) => match.hit);
    const genius =
      geniusLyrics.length === 0
        ? []
        : uniqueGeniusLyricsHits(geniusLyrics, [
            ...lyricSongsOf(visible),
            ...shown.flatMap((row) =>
              row.type === "hit" && row.hit.kind === "song"
                ? [row.hit.song]
                : row.type === "ytSong"
                  ? [streamedLookup(row.song)]
                  : [],
            ),
          ]);
    const online: OnlineLyrics = {
      hits: genius,
      more: moreGenius,
      status: lyricsFirst || filtered ? onlineStatus : null,
    };
    return { visible, online };
  };
  // With filter pills on: one section per pill, each its full list, and no top result (#1815).
  if (filtered) {
    for (const section of sections) {
      if (section === "lyrics") {
        const { visible, online } = lyricParts();
        rows.push(...lyricRows(visible, online, true, language));
        continue;
      }
      if (section === "coversAndRemixes") {
        // A Library song can show in Songs too: its rows here have keys of their own.
        if (covers.length === 0) continue;
        rows.push(
          heading("coversAndRemixes", filterLabels(language)[section], covers.length),
          ...covers.map((row) => ({ ...row, key: `covers:${row.key}` })),
        );
        continue;
      }
      const kind = FILTER_KINDS[section];
      const group = results.groups.find((each) => each.kind === kind);
      const { listed, total } = groupContent(kind, group);
      if (total === 0) continue;
      rows.push(heading(kind, filterLabels(language)[section], total), ...listed);
      if (listed.length < total)
        rows.push({ type: "capped", key: `capped:${kind}`, shown: listed.length, total });
    }
    if (yt !== null && yt.playlists.length > 0) rows.push(...ytNoteRows(yt, language));
    return { rows, selectable };
  }
  const found: SearchGroup<SearchHit>[] = [...results.groups];
  for (const kind of YT_KINDS)
    if (ytRows(kind).length > 0 && !found.some((group) => group.kind === kind))
      found.push({ kind, items: [], total: 0 });
  if (topResult !== null)
    rows.push(
      { type: "heading", key: "heading:top", label: catalogueOf(language).playbackText.topResult },
      leadId === null || (topResult.type !== "hit" && topResult.type !== "ytSong")
        ? topResult
        : { ...topResult, lead: true },
    );
  if (line !== undefined) {
    rows.push({
      type: "lyric",
      lead: true,
      key: `top:lyric:${line.source === "library" ? line.song.id : "yt:" + line.song.videoId}`,
      hit: line,
    });
  }
  const { visible, online } = lyricParts();
  const ownLyrics = lyricRows(visible, NO_ONLINE_LYRICS, lyricsExpanded, language);
  const onlineLyrics = lyricRows([], online, lyricsExpanded, language, "lyricsOnline");
  // Lines found on this device come first for a phrase; Genius's songs always follow Songs.
  if (lyricsFirst) rows.push(...ownLyrics);
  const afterSongs = lyricsFirst ? onlineLyrics : [...ownLyrics, ...onlineLyrics];
  const afterTopResult = rows.length;
  // Groups go by their best match, the Library's or YT Music's (Core's `searchKindOrder`).
  const candidates: SearchEntry[] = [
    ...results.groups.flatMap((group) => group.items.slice(0, 1)),
    ...ytArtists.map((artist) => ({ kind: "artist" as const, name: artist.name })),
    ...ytAlbums.map((album) => ({
      kind: "album" as const,
      name: album.title,
      also: album.artists,
    })),
    ...parts.placed.map((row) =>
      row.source === "library"
        ? songHit(row.track)
        : {
            kind: "song" as const,
            name: row.song.title,
            also:
              row.song.album === null ? row.song.artists : [...row.song.artists, row.song.album],
          },
    ),
  ];
  const groups = searchKindOrder(query, candidates).flatMap((kind) =>
    found.filter((group) => group.kind === kind && (kind !== "song" || songTotal > 0)),
  );
  for (const group of groups) {
    const { listed: groupRows, total } = groupContent(group.kind, group);
    rows.push({
      type: "heading",
      key: `heading:${group.kind}`,
      label: `${labels(language)[group.kind]} · ${formatNumber(language, total)}`,
    });
    const open = expanded.has(group.kind) || groups.length === 1;
    const shown = open ? groupRows : groupRows.slice(0, PREVIEW[group.kind]);
    rows.push(...shown);
    if (shown.length < total && !open)
      rows.push({ type: "more", key: `more:${group.kind}`, kind: group.kind, total });
    else if (shown.length < total)
      rows.push({ type: "capped", key: `capped:${group.kind}`, shown: shown.length, total });
    if (group.kind === "song") rows.push(...afterSongs);
  }
  if (!groups.some((group) => group.kind === "song")) rows.splice(afterTopResult, 0, ...afterSongs);
  if (yt !== null && yt.playlists.length > 0)
    rows.push(...ytNoteRows(yt, language), ...communityPlaylistRows(yt.playlists, language));
  const [, first, under] = rows;
  if (
    (first?.type === "hit" || first?.type === "ytSong") &&
    first.lead === true &&
    under?.type === "heading"
  )
    rows[2] = { ...under, underLead: true };
  return { rows, selectable };
};

/** The line standing in for the library's results when nothing in it matches. */
export const noLibraryResultsRow = (query: string, language: AppLanguage = "en"): ResultRow => ({
  type: "note",
  key: "note:library",
  text: catalogueOf(language).playbackText.nothingInYourLibraryMatchesValue(query.trim()),
});

/** Online's quiet lines. */
const ytNotes = (language: AppLanguage): Readonly<Record<YtSectionNote, string>> => ({
  noMatches: catalogueOf(language).playbackText.nothingOnlineMatches,
  allInLibrary: catalogueOf(language).playbackText.everythingFoundOnlineIsAlreadyInYourLibrary,
  offline: catalogueOf(language).playbackText.youreOfflineSoOnlyYourLibraryShows,
  failed: catalogueOf(language).playbackText.couldntSearchOnline,
});

/** Online's quiet line, if it has one. */
const ytNoteRows = (view: YtSectionView<NativeYtSong>, language: AppLanguage): ResultRow[] =>
  view.note === null ? [] : [{ type: "note", key: "note:yt", text: ytNotes(language)[view.note] }];

/** Why nothing online shows (Core's `ytOnlineBlock`): one quiet line at the end, if any. */
export const ytBlockRows = (
  block: YtOnlineBlock | null,
  language: AppLanguage = "en",
): ResultRow[] => {
  if (block === null) return [];
  const { playbackText } = catalogueOf(language);
  const text =
    block === "offline"
      ? playbackText.youreOfflineSoOnlyYourLibraryShows
      : playbackText.mobileDataIsOffForYtMusic;
  return [{ type: "note", key: "note:ytBlock", text }];
};

/**
 * What follows the Library's results for Online: skeleton rows while the
 * query loads (where its results will go), else its quiet line, if any. With
 * a Community playlists shelf the line is already above it (`searchLayout`).
 */
export const ytFooterRows = (
  view: YtSectionView<NativeYtSong> | null,
  language: AppLanguage = "en",
): ResultRow[] => {
  if (view === null) return [];
  if (view.loading) return [{ type: "skeleton", key: "skeleton:yt" }];
  return view.playlists.length > 0 ? [] : ytNoteRows(view, language);
};

/**
 * What Add Songs says under "No results" once its searches settled with no song for [query]:
 * the lines Search shows then, the Library's and why there is nothing online.
 */
export const noSongsMessage = (
  query: string,
  view: YtSectionView<NativeYtSong> | null,
  block: YtOnlineBlock | null,
  language: AppLanguage = "en",
): string =>
  [
    noLibraryResultsRow(query, language),
    ...ytFooterRows(view, language),
    ...ytBlockRows(block, language),
  ]
    .flatMap((row) => (row.type === "note" ? [row.text] : []))
    .join("\n");

/**
 * What a row is to Search's search key (Core's `searchKeyRow`): a result a tap
 * acts on, a placeholder for online results still loading, or neither.
 */
export const searchKeyKind = (row: ResultRow): SearchKeyRowKind => {
  switch (row.type) {
    case "hit":
    case "ytSong":
    case "ytArtist":
    case "ytAlbum":
    case "ytPlaylist":
    case "lyric":
    case "geniusLyric":
      return "result";
    case "skeleton":
      return "pending";
    case "heading":
    case "geniusState":
    case "moreLyrics":
    case "more":
    case "capped":
    case "note":
      return "other";
  }
};
