import {
  catalogueOf,
  formatNumber,
  GENIUS_LYRICS_SEARCH_PREVIEW,
  isAskedVersion,
  isLyricPhraseQuery,
  joinArtists,
  recordingMatches,
  namedTopSource,
  searchKindOrder,
  searchLeadSong,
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
  | { readonly type: "heading"; readonly key: string; readonly label: string }
  | { readonly type: "lyric"; readonly key: string; readonly hit: LocalLyricsHit }
  | { readonly type: "geniusLyric"; readonly key: string; readonly hit: GeniusLyricsHit }
  | {
      readonly type: "geniusState";
      readonly key: string;
      readonly status: "signedOut" | "offline" | "failed";
    }
  | { readonly type: "moreLyrics"; readonly key: string; readonly total: number }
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
      /** The Top Result is Search's lone song, shown once (Core's `searchLeadSong`, #2372). */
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
      /** The Top Result is Search's lone song, shown once (Core's `searchLeadSong`, #2372). */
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

const lyricRows = (
  hits: readonly LocalLyricsHit[],
  geniusHits: readonly GeniusLyricsHit[],
  expanded: boolean,
  language: AppLanguage,
  onlineStatus: "signedOut" | "offline" | "failed" | null,
): ResultRow[] => {
  if (hits.length === 0 && geniusHits.length === 0 && onlineStatus === null) return [];
  const shown = expanded ? hits : hits.slice(0, LYRIC_PREVIEW);
  const shownGenius = expanded ? geniusHits : geniusHits.slice(0, GENIUS_LYRICS_SEARCH_PREVIEW);
  const total = hits.length + geniusHits.length;
  return [
    {
      type: "heading",
      key: "heading:lyrics",
      label: `${catalogueOf(language).playbackText.lyricsSearchSection} · ${formatNumber(language, total)}`,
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
    ...(shown.length < hits.length || shownGenius.length < geniusHits.length
      ? [{ type: "moreLyrics" as const, key: "more:lyrics", total }]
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

/**
 * The Library songs a lyric search leaves out: those Songs shows, whose lyric hits would only
 * repeat them (the song results and the Library's files among YT Music's [placed]). None while
 * filter pills are on ([filters]): Songs may not show, and `resultRows` leaves out of Lyrics
 * the songs the sections on show.
 */
export const lyricsSkipIds = (
  results: SearchResults<SearchHit> | null,
  placed: readonly PlacedYtSong[],
  filters: readonly SearchFilter[],
): ReadonlySet<number> =>
  filters.length > 0
    ? new Set()
    : new Set([
        ...(results === null ? [] : songResults(results).map((song) => song.id)),
        ...placed.flatMap((row) => (row.source === "library" ? [row.track.id] : [])),
      ]);

/** A Library song as naming it by its title compares it (Core's `queryNamesTitle`). */
const namedLibrarySong = (song: SongRow): NamedSong => ({
  title: song.title,
  artists: [song.artist],
});

/**
 * [results] with the Library song [query] names by its title as the top result (Core's
 * `topNamedSong`: the first original track, unless the query asks for a version; #1470, #1813).
 * [libraryCopy] is the Library's copy of the song YT Music found that the query names (its
 * `namedInLibrary`): on top when the Library's own songs have no original the query names, and
 * in the Songs group (and its count) when search didn't list it there. Unchanged when the query
 * names none.
 */
export const namedSongOnTop = (
  results: SearchResults<SearchHit>,
  query: string,
  libraryCopy: SongRow | null = null,
): SearchResults<SearchHit> => {
  const songs = results.groups.find((group) => group.kind === "song")?.items ?? [];
  const describe = (hit: SearchHit): NamedSong =>
    hit.kind === "song" ? namedLibrarySong(hit.song) : { title: "", artists: [] };
  const named = topNamedSong(query, songs, describe);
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
 * Whose song the query names is on top (Core's `namedTopSource`): the Library's song on top,
 * else YT Music's; the Library's too when the song on top is its copy of YT Music's named song,
 * which `namedSongOnTop` puts there. Null when the top result names no song.
 */
const topNamedBy = (
  results: SearchResults<SearchHit>,
  yt: YtSectionView<NativeYtSong> | null,
  query: string,
): "library" | "yt" | null => {
  const top = results.top?.kind === "song" ? results.top.song : null;
  const namedInLibrary = yt?.namedInLibrary ?? null;
  // The Library's copy of it on top (`recordingMatches`, as the Library's finder found it).
  if (top !== null && namedInLibrary !== null && recordingMatches(top, namedInLibrary))
    return "library";
  const ytTop = yt?.top?.kind === "song" ? yt.top.song : null;
  const source = namedTopSource(query, top === null ? null : namedLibrarySong(top), ytTop);
  return source === "online" ? "yt" : source;
};

/**
 * Whether Search's top result is a song [query] names by its title, with or without its artist
 * (#1470, #1813): then the query isn't a lyric phrase, so Lyrics follow Songs and Genius isn't
 * asked.
 */
export const namesTopSong = (
  results: SearchResults<SearchHit>,
  yt: YtSectionView<NativeYtSong> | null,
  query: string,
): boolean => topNamedBy(results, yt, query) !== null;

/** A song row's track, as Core's `searchLeadSong` compares the Top Result with Songs'. */
const songIdentity = (row: ResultRow): string | null =>
  row.type === "hit" && row.hit.kind === "song"
    ? `library:${row.hit.song.id}`
    : row.type === "ytSong"
      ? `yt:${row.song.videoId}`
      : null;

/**
 * The track Search shows as its lead song (a Top Result row with `lead`), to hold for the query
 * (`resultRows`' [heldLead]); null when none is.
 */
export const leadSongOf = (rows: readonly ResultRow[]): string | null => {
  const lead = rows.find((row) => (row.type === "hit" || row.type === "ytSong") && row.lead);
  return lead === undefined ? null : songIdentity(lead);
};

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

/** A lyric hit's song, as Genius's hits are matched against it. */
const lyricSongsOf = (hits: readonly LocalLyricsHit[]) =>
  hits.map((hit) =>
    hit.source === "library"
      ? {
          title: hit.song.title,
          artist: hit.song.artist,
          album: hit.song.album,
          durationMs: hit.song.durationMs,
        }
      : {
          title: hit.song.title,
          artist: joinArtists(hit.song.artists),
          album: hit.song.album,
          durationMs: hit.song.durationMs ?? 0,
        },
  );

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
 * the query names by its title (`namesTopSong`) comes before a Library top result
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
 * top result and no playlists or genres (#1815). A lone song result that is the top result's own
 * track shows once, as the top result's lead row, and Songs goes (Core's `searchLeadSong`,
 * #2372); [heldLead] is the lead this query showed (`leadSongOf`), which stays while it's on top.
 */
export const resultRows = (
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
  heldLead: string | null = null,
): ResultRow[] => {
  const rows: ResultRow[] = [];
  const filtered = sections.length > 0;
  // The songs shown, which Lyrics leaves out: Songs' without filters, else those of the
  // sections on.
  const libraryShown = !filtered || sections.includes("songs");
  const shownLibrary = [
    ...(libraryShown
      ? songsOf(results.groups.find((group) => group.kind === "song")?.items ?? [])
      : []),
    ...(filtered || results.top?.kind !== "song" ? [] : [results.top.song]),
    ...(sections.includes("coversAndRemixes")
      ? parts.coversAndRemixes.flatMap((song) =>
          song.from === "library" ? songsOf([song.hit]) : [],
        )
      : []),
  ];
  const shownPlaced = [
    ...(libraryShown ? parts.placed : []),
    ...(sections.includes("coversAndRemixes")
      ? parts.coversAndRemixes.flatMap((song) => (song.from === "yt" ? [song.row] : []))
      : []),
  ];
  for (const row of shownPlaced) if (row.source === "library") shownLibrary.push(row.track);
  const songIds = new Set(shownLibrary.map((song) => song.id));
  const streamedVideoIds = new Set(
    shownPlaced.flatMap((row) => (row.source === "stream" ? [row.song.videoId] : [])),
  );
  const visibleLyrics = lyrics.filter((hit) =>
    hit.source === "library" ? !songIds.has(hit.song.id) : !streamedVideoIds.has(hit.song.videoId),
  );
  // Genius's hits leave out the songs a Lyrics row shows. A song in Songs keeps its hit: a
  // phrase query finds its song in Lyrics, so the original isn't left to its covers (#1115).
  const visibleGenius = uniqueGeniusLyricsHits(geniusLyrics, lyricSongsOf(visibleLyrics));
  // A query naming the song on top by its title isn't a lyric phrase (#1470, #1813).
  const named = topNamedBy(results, yt, query);
  const lyricsFirst = isLyricPhraseQuery(query, named !== null);
  const lyricSection = (): ResultRow[] =>
    lyricRows(
      visibleLyrics,
      visibleGenius,
      lyricsExpanded || filtered,
      language,
      lyricsFirst || filtered ? onlineStatus : null,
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
  // With filter pills on: one section per pill, each its full list, and no top result (#1815).
  if (filtered) {
    for (const section of sections) {
      if (section === "lyrics") {
        rows.push(...lyricSection());
        continue;
      }
      if (section === "coversAndRemixes") {
        // A Library song can show in Songs too: its rows here have keys of their own.
        const versions = parts.coversAndRemixes.map((song) => {
          const row =
            song.from === "library" ? hitRow(song.hit, false) : placedRow(song.row, false);
          return { ...row, key: `covers:${row.key}` };
        });
        rows.push(
          heading("coversAndRemixes", filterLabels(language)[section], versions.length),
          ...versions,
        );
        continue;
      }
      const kind = FILTER_KINDS[section];
      const group = results.groups.find((each) => each.kind === kind);
      const listed = [...(group?.items ?? []).map((hit) => hitRow(hit, false)), ...ytRows(kind)];
      const total = (group?.total ?? 0) + ytRows(kind).length;
      rows.push(heading(kind, filterLabels(language)[section], total), ...listed);
      if (listed.length < total)
        rows.push({ type: "capped", key: `capped:${kind}`, shown: listed.length, total });
    }
    if (yt !== null && yt.playlists.length > 0) rows.push(...ytNoteRows(yt, language));
    return rows;
  }
  if (lyricsFirst) rows.push(...lyricSection());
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
  const topResult =
    results.top !== null && named !== "yt" ? hitRow(results.top, true) : ytTopResult;
  const found: SearchGroup<SearchHit>[] = [...results.groups];
  for (const kind of YT_KINDS)
    if (ytRows(kind).length > 0 && !found.some((group) => group.kind === kind))
      found.push({ kind, items: [], total: 0 });
  // The lone song that is the top result's own track shows once, as the top result (#2372).
  const songGroup = found.find((group) => group.kind === "song");
  const songRows =
    songGroup === undefined
      ? []
      : [...songGroup.items.map((hit) => hitRow(hit, false)), ...ytRows("song")];
  const songTotal = (songGroup?.total ?? 0) + parts.placed.length;
  const lead =
    topResult === null
      ? null
      : searchLeadSong(
          {
            filtered: false,
            top: songIdentity(topResult),
            songs: songRows.flatMap((row) => songIdentity(row) ?? []),
            songTotal,
          },
          heldLead,
        );
  // Songs goes while the lead is its only song; songs that came later show in it.
  const songsInLead =
    lead !== null &&
    songTotal === 1 &&
    songRows.length === 1 &&
    songRows.every((row) => songIdentity(row) === lead);
  if (topResult !== null)
    rows.push(
      { type: "heading", key: "heading:top", label: catalogueOf(language).playbackText.topResult },
      lead === null || (topResult.type !== "hit" && topResult.type !== "ytSong")
        ? topResult
        : { ...topResult, lead: true },
    );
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
    found.filter((group) => group.kind === kind && !(songsInLead && kind === "song")),
  );
  for (const group of groups) {
    const extra = ytRows(group.kind);
    const total = group.total + extra.length;
    rows.push({
      type: "heading",
      key: `heading:${group.kind}`,
      label: `${labels(language)[group.kind]} · ${formatNumber(language, total)}`,
    });
    const groupRows: ResultRow[] = [...group.items.map((hit) => hitRow(hit, false)), ...extra];
    const open = expanded.has(group.kind) || groups.length === 1;
    const shown = open ? groupRows : groupRows.slice(0, PREVIEW[group.kind]);
    rows.push(...shown);
    if (shown.length < total && !open)
      rows.push({ type: "more", key: `more:${group.kind}`, kind: group.kind, total });
    else if (shown.length < total)
      rows.push({ type: "capped", key: `capped:${group.kind}`, shown: shown.length, total });
    if (group.kind === "song" && !lyricsFirst) rows.push(...lyricSection());
  }
  if (!lyricsFirst && !groups.some((group) => group.kind === "song"))
    rows.splice(afterTopResult, 0, ...lyricSection());
  if (yt !== null && yt.playlists.length > 0)
    rows.push(...ytNoteRows(yt, language), ...communityPlaylistRows(yt.playlists, language));
  return rows;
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
 * a Community playlists shelf the line is already above it (`resultRows`).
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
