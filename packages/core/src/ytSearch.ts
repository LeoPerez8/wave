/**
 * What Search has asked YouTube Music: the songs, artists, albums and
 * community playlists it found for what's typed, which join the Library's
 * results (the integrated view).
 * The Library | Online toggle at the end of the search field's row picks it.
 * Typing alone asks only when the Library has nothing for the query (and
 * Library wasn't picked); once Online is picked the view follows the query
 * until the field is cleared. Library hides YouTube Music's results with no
 * new request, and Online shows them again without asking when the query is
 * the one they answer. It loads in the background, shows a skeleton in place
 * of the last query's results while the next one loads, drops answers to
 * queries that are no longer typed, and turns a failure into a quiet line.
 * Off in Settings, it stays
 * hidden, with no toggle, and nothing is requested.
 */

import type { YtPick } from "./onlineToggle.ts";
import { identityKey } from "./library.ts";
import { titleName } from "./lyricsAndGenre.ts";
import { artistPhotoName, namesAnArtist } from "./artistPhoto.ts";
import { createSearchIndex, normalizeSearchText, type SearchEntry } from "./search.ts";
import { songVersionsOf } from "./songVersion.ts";
import { MUSIC_VIDEO_NOTE, musicVideoAudioTrack } from "./spotifyImport.ts";
import { recordingMatchTitle, songSearchQuery } from "./ytMusic.ts";
import { queryNamesTitle, splitCoversAndRemixes, topNamedSong } from "./titleArtistQuery.ts";
import {
  ytArtistMergedSongCount,
  ytArtistQuery,
  type YtArtistAlbum,
  type YtArtistCandidate,
  type YtArtistSaved,
} from "./ytArtist.ts";
import type { YtSong } from "./ytMusic.ts";

/** Why the section shows a quiet line instead of results. */
export type YtQuietReason = "offline" | "failed";

/**
 * Who asked YT Music: the user, by picking Online, or Search on its own
 * because the Library has nothing for the query.
 */
export type YtAskedBy = "user" | "auto";

/**
 * A community playlist (docs/spec.md, Language) as YouTube Music's search
 * lists it: a playlist one of its users made.
 */
export interface YtCommunityPlaylist {
  /** The playlist's id, without the `VL` its page adds. */
  readonly playlistId: string;
  readonly title: string;
  /** Who made it, or null when YouTube Music doesn't say. */
  readonly author: string | null;
  readonly artworkUrl: string | null;
}

/**
 * What YT Music found for a query: its songs, artists, albums and community
 * playlists, each in its order.
 */
export interface YtSearchAnswer<S extends YtSong = YtSong> {
  readonly songs: readonly S[];
  readonly artists: readonly YtArtistCandidate[];
  readonly albums: readonly YtArtistAlbum[];
  readonly playlists: readonly YtCommunityPlaylist[];
}

const NO_ANSWER: YtSearchAnswer<never> = { songs: [], artists: [], albums: [], playlists: [] };

/** YT Music's answer to [query], kept while Library shows, for Online to show again. */
export type YtKeptAnswer<S extends YtSong = YtSong> = {
  readonly query: string;
} & YtSearchAnswer<S>;

/** The section's state; [S] is the song as the caller has it (the native result, say). */
export type YtSection<S extends YtSong = YtSong> =
  /** YT Music is off: no toggle, nothing asked. */
  | { readonly status: "hidden" }
  /**
   * Too little is typed to ask about: nothing shows. [pick] is the toggle's
   * segment picked since the field was last cleared (null: none).
   */
  | { readonly status: "idle"; readonly pick: YtPick | null }
  /**
   * The Library's results for [query] show alone, nothing asked: the Library
   * has results for it, or Library was [picked]. [kept] is the last answer
   * Online showed.
   */
  | {
      readonly status: "offered";
      readonly query: string;
      readonly picked: boolean;
      readonly kept: YtKeptAnswer<S> | null;
    }
  /**
   * YT Music is asked for [query] [delayMs] from now: at once when tapped,
   * once typing pauses. A skeleton stands where its results will go; the
   * last query's are gone.
   */
  | {
      readonly status: "loading";
      readonly query: string;
      readonly by: YtAskedBy;
      readonly delayMs: number;
    }
  | ({
      readonly status: "results";
      readonly query: string;
      readonly by: YtAskedBy;
    } & YtSearchAnswer<S>)
  | {
      readonly status: "quiet";
      readonly query: string;
      readonly reason: YtQuietReason;
      readonly by: YtAskedBy;
    };

export type YtSectionEvent<S extends YtSong = YtSong> =
  /**
   * What's in the search field now, whether YT Music is on in Settings and
   * whether the Library has results for it.
   */
  | {
      readonly type: "typed";
      readonly query: string;
      readonly enabled: boolean;
      /** Undefined while the Library lookup is pending. */
      readonly libraryHasResults: boolean | undefined;
      /**
       * Whether Search online acts as Always (`searchOnlineAlways`): with nothing
       * picked since the field was last cleared, Online is, and every query
       * is asked once typing pauses. Undefined: Only on demand.
       */
      readonly always?: boolean;
    }
  /** A segment of the Library | Online toggle was tapped. */
  | { readonly type: "picked"; readonly pick: YtPick }
  /**
   * YT Music answered [query]. [videos] is its Videos search, asked only when
   * `ytSearchAsksVideos` says so; its matching official music videos join the songs.
   * [playlists] is its Community playlists search, where the caller has it by
   * then; one still on its way follows as `playlistsFound`. [single] is the page of the release
   * `ytSearchSingleToRead` names, when the caller read it: its track the query names goes first.
   */
  | ({
      readonly type: "found";
      readonly query: string;
      readonly videos?: readonly S[] | undefined;
      readonly single?: readonly S[] | undefined;
      readonly playlists?: readonly YtCommunityPlaylist[] | undefined;
    } & Omit<YtSearchAnswer<S>, "playlists">)
  /**
   * YT Music's Community playlists search answered [query], after its songs,
   * artists and albums (`found`), which don't wait for it. They join that
   * answer while it is still the one shown or kept; any other is left alone.
   */
  | {
      readonly type: "playlistsFound";
      readonly query: string;
      readonly playlists: readonly YtCommunityPlaylist[];
    }
  | { readonly type: "failed"; readonly query: string; readonly reason: YtQuietReason };

export const YT_SECTION_HIDDEN: { readonly status: "hidden" } = { status: "hidden" };

/** How long typing has to pause before YT Music is asked. */
export const YT_SEARCH_DEBOUNCE_MS = 300;

/** The fewest characters worth asking YT Music about. */
const MIN_QUERY_LENGTH = 2;

/** The query to send for what's typed, or null when there's too little to search for. */
export const ytSearchQuery = (text: string): string | null => {
  const query = text.replace(/\s+/g, " ").trim();
  return query.length < MIN_QUERY_LENGTH ? null : query;
};

/** A YT Music song found by [query] as Search finds the Library's: by title, artists or album. */
const matchesQuery = (query: string, songs: readonly YtSong[]): readonly YtSong[] => {
  const index = createSearchIndex(
    songs.map((song) => ({
      kind: "song" as const,
      name: song.title,
      also: song.album === null ? song.artists : [...song.artists, song.album],
      song,
    })),
  );
  return index.search(query).groups.flatMap((group) => group.items.map((item) => item.song));
};

/**
 * Whether every official music video of YT Music's Videos search the query finds shows among
 * the songs for [query], standing in for a recording its Songs lack (else only one that
 * `withVideos` picks may): when no song result is found by it, or when the songs
 * the query names by their title are all covers & remixes (`splitCoversAndRemixes`). For
 * "skyfall adele" YT Music's Songs hold only others' Skyfalls, karaoke and albums named after
 * Adele. Karaoke, in-the-style-of, cover and tribute titles do not count as that recording.
 */
export const ytSearchAsksVideos = (query: string, songs: readonly YtSong[]): boolean => {
  const named = (song: YtSong): boolean => queryNamesTitle(query, song);
  const { originals, coversAndRemixes } = splitCoversAndRemixes(query, songs, (song) => song);
  if (coversAndRemixes.some(named) && !originals.some(named)) return true;
  return (
    matchesQuery(
      query,
      songs.filter((song) => !/\b(?:karaoke|in the style of|cover|tribute)\b/iu.test(song.title)),
    ).length === 0
  );
};

/**
 * [title] without its music video notes ("Skyfall (Official Lyric Video)" is "Skyfall", as its
 * album lists it), or as it is when nothing else would be left.
 */
export const videoTitle = (title: string): string =>
  title
    .replace(/\s*[([]([^()[\]]*)[)\]]/gu, (note, inside: string) =>
      MUSIC_VIDEO_NOTE.test(inside.trim()) ? "" : note,
    )
    .trim() || title;

/** The extra Songs search `ytSearchVideoAudioTrack` asks for, and what its answer makes of the songs. */
export interface YtVideoAudioTrackSearch<S extends YtSong> {
  /** The Songs query: the video's title without its video notes, then its artist. */
  readonly query: string;
  /** [songs] with the audio track found in [results] first, or [songs] as they came when none is. */
  readonly resolve: (results: readonly S[]) => readonly S[];
}

/**
 * The Songs search Search asks before the answer shows when the first official video it would
 * show among [songs] (`withVideos`, any query) credits an artist and no song shown is its audio
 * track (`musicVideoAudioTrack`), else null (#1915). The track the search finds goes first among
 * the songs, so the video is left out as when Songs' own answer has the track.
 */
export const ytSearchVideoAudioTrack = <S extends YtSong>(
  query: string,
  songs: readonly S[],
  videos: readonly S[] | undefined,
): YtVideoAudioTrackSearch<S> | null => {
  if (videos === undefined) return null;
  const merged = withVideos(query, songs, videos);
  const video = merged.find(
    (song) => song.videoType === "MUSIC_VIDEO_TYPE_OMV" && creditsAnArtist(song),
  );
  if (!video || musicVideoAudioTrack(video, merged)) return null;
  return {
    query: songSearchQuery({ ...video, title: recordingMatchTitle(videoTitle(video.title)) }),
    resolve: (results: readonly S[]): readonly S[] => {
      const track = musicVideoAudioTrack(video, results);
      return track === null
        ? songs
        : [track, ...songs.filter((song) => song.videoId !== video.videoId)];
    },
  };
};

/** A song's title as songs that are the same song share it, without its notes. */
const baseTitle = (song: YtSong): string => normalizeSearchText(titleName(song.title));

/** Whether [a] and [b] credit an artist in common. */
const shareArtist = (a: YtSong, b: YtSong): boolean => {
  const own = new Set(a.artists.map(normalizeSearchText));
  return b.artists.some((artist) => own.has(normalizeSearchText(artist)));
};

/**
 * [songs], with official music videos (`MUSIC_VIDEO_TYPE_OMV`) of [videos] first, each with its
 * music video notes set aside and once per artist and title, the most watched of those sharing
 * them (YouTube's first when none says). When `ytSearchAsksVideos` says so,
 * those the query finds; otherwise the first the query names by its title, standing in for a
 * recording [songs] lack, when it marks no version and no song of that title credits its artist
 * ("skyfall" shows Adele's, whose recording YT Music's Songs don't hold; "rolling in the deep"
 * none, since its first is Adele's and her audio is among the songs, so covers' videos stay out),
 * and no original song of that title has been played at least as often as it was watched
 * (`views`; "confident" shows none, since Justin Bieber's track outplays every video of it). User
 * uploads and other videos never show.
 */
const withVideos = <S extends YtSong>(
  query: string,
  songs: readonly S[],
  videos: readonly S[] | undefined,
): readonly S[] => {
  if (videos === undefined) return songs;
  const official = videos
    .filter((video) => video.videoType === "MUSIC_VIDEO_TYPE_OMV")
    .map((video) => ({ ...video, title: videoTitle(video.title) }));
  // A reupload YouTube marks official and credits to the artist can come before the artist's own
  // video of that title in a signed-in account's answer: the most watched of them stands in.
  const mostWatched = (video: S): S =>
    official.reduce(
      (best, other) =>
        baseTitle(other) === baseTitle(video) &&
        shareArtist(other, video) &&
        (other.views ?? -1) > (best.views ?? -1)
          ? other
          : best,
      video,
    );
  const first = official.find((video) => queryNamesTitle(query, video));
  const named = first === undefined ? undefined : mostWatched(first);
  const candidates = ytSearchAsksVideos(query, songs)
    ? matchesQuery(query, official)
    : named !== undefined &&
        songVersionsOf(named).length === 0 &&
        !songs.some(
          (song) =>
            baseTitle(song) === baseTitle(named) &&
            (shareArtist(song, named) ||
              // An original of that title played at least as often as the video is watched is
              // the song meant: "confident" is Justin Bieber's track, not a hymn's video (#2005).
              (songVersionsOf(song).length === 0 && (song.views ?? -1) >= (named.views ?? 0))),
        )
      ? [named]
      : [];
  const found = new Set(candidates);
  const shown: S[] = [];
  for (const video of official)
    if (
      found.has(video) &&
      !shown.some((each) => baseTitle(each) === baseTitle(video) && shareArtist(each, video))
    )
      shown.push(mostWatched(video));
  return shown.length === 0 ? songs : [...shown, ...songs];
};

/** Whether [song] credits an artist, not only a stand-in such as a compilation's "Various Artists". */
const creditsAnArtist = (song: YtSong): boolean =>
  song.artists.some((artist) => namesAnArtist(artistPhotoName(artist)));

/** Whether [query] names [song] by its title and it's credited to an artist. */
const namedSong = (query: string, song: YtSong): boolean =>
  queryNamesTitle(query, song) && creditsAnArtist(song);

/**
 * The single or EP Search reads for [query] (#1955, #1986): the first release of YT Music's Albums
 * answer that is a single or EP the query names by its title, when the songs Search would show
 * from [answer] (official videos `withVideos` adds included) don't start with a song the query
 * names and none it names credits that release's artist; else null. A copy credited only to
 * "Various Artists" doesn't count as named. A signed-in Songs search can lack a song its single
 * holds ("be your love": Bishop Briggs's), so the song would show only inside it, or under other
 * artists' songs of that title further down (杜德偉's, Airi Suzuki's).
 */
export const ytSearchSingleToRead = (
  query: string,
  answer: {
    readonly songs: readonly YtSong[];
    readonly videos?: readonly YtSong[] | undefined;
    readonly albums: readonly YtArtistAlbum[];
  },
): YtArtistAlbum | null => {
  const release = answer.albums.find(
    (album) =>
      (album.releaseType === "single" || album.releaseType === "ep") &&
      queryNamesTitle(query, album),
  );
  if (release === undefined) return null;
  const songs = withVideos(query, answer.songs, answer.videos);
  const first = songs[0];
  if (first !== undefined && namedSong(query, first)) return null;
  const own = new Set(release.artists.map(normalizeSearchText));
  const byItsArtist = (song: YtSong): boolean =>
    song.artists.some((artist) => own.has(normalizeSearchText(artist)));
  return songs.some((song) => namedSong(query, song) && byItsArtist(song)) ? null : release;
};

/** For a bare title with several unmarked recordings, plays break the tie (#2573).
 * Keep provider order for equal counts and leave artist and version searches alone. */
const preferMostPlayed = <S extends YtSong>(query: string, songs: readonly S[]): readonly S[] => {
  const title = normalizeSearchText(query);
  let first = -1;
  let best = -1;
  for (const [index, song] of songs.entries()) {
    if (normalizeSearchText(song.title) !== title || songVersionsOf(song).length > 0) continue;
    if (first === -1) first = index;
    if (best === -1 || (song.views ?? -1) > (songs[best]!.views ?? -1)) best = index;
  }
  if (first === best) return songs;
  return [
    ...songs.slice(0, first),
    songs[best]!,
    ...songs.slice(first, best),
    ...songs.slice(best + 1),
  ];
};

/** [songs] with the track of [single] that [query] names first, when it has one not among them. */
const withSingle = <S extends YtSong>(
  query: string,
  songs: readonly S[],
  single: readonly S[] | undefined,
): readonly S[] => {
  const named = single?.find((track) => namedSong(query, track));
  if (named === undefined || songs.some((song) => song.videoId === named.videoId)) return songs;
  return [named, ...songs];
};

/** A line the section shows instead of results: an outcome (while loading, a skeleton shows). */
export type YtSectionNote = "noMatches" | "allInLibrary" | YtQuietReason;

/** What the Library already has of YT Music's results, so Search doesn't repeat it. */
export interface YtSearchLibrary<S extends YtSong> {
  /** Core's `libraryFinder`/`libraryMatcher`. */
  readonly hasSong: (song: S) => boolean;
  /** Core's `libraryArtistFinder`. */
  readonly hasArtist: (artist: YtArtistCandidate) => boolean;
  /** Core's `libraryReleaseFinder`. */
  readonly hasAlbum: (album: YtArtistAlbum) => boolean;
}

/**
 * A Library that holds nothing, for a search whose Library isn't read yet
 * (DJ's, while the Library's search index loads): every result YT Music
 * found shows.
 */
export const YT_SEARCH_NO_LIBRARY: YtSearchLibrary<YtSong> = {
  hasSong: () => false,
  hasArtist: () => false,
  hasAlbum: () => false,
};

/** YT Music's best result: an artist, an album or a song it found that the Library lacks. */
export type YtSearchTop<S extends YtSong> =
  | { readonly kind: "artist"; readonly artist: YtArtistCandidate }
  | { readonly kind: "album"; readonly album: YtArtistAlbum }
  | { readonly kind: "song"; readonly song: S };

export interface YtSectionView<S extends YtSong> extends YtSearchAnswer<S> {
  /**
   * YT Music's best match, from what's shown: the top result when the Library
   * has nothing for the query. Null while the query loads.
   */
  readonly top: YtSearchTop<S> | null;
  /**
   * The song YT Music found that is its best result for the query, over everything it found
   * (`topNamedSong` first), when the Library has it, so it isn't shown: the top result is the
   * Library's copy, and [top] is null rather than another result (#1813, #2006). Null otherwise.
   */
  readonly namedInLibrary: S | null;
  readonly note: YtSectionNote | null;
  /**
   * The query is being asked: skeleton rows stand where YT Music's results
   * will go (after the Library's), with nothing of the last query's shown.
   */
  readonly loading: boolean;
  /**
   * Search shows YouTube Music's results (an integrated view): a Library
   * album opened from it opens integrated.
   */
  readonly integrated: boolean;
}

/**
 * YT Music's best of [shown] for [query]: the song the query names by its title (`topNamedSong`:
 * the original track unless the query asks for a version; one it names a letter off gives way to
 * an album or artist whose name is the query), else the result that matches it best
 * as Search ranks the Library's (artists, then albums, then songs among equals; names that are the
 * query: songs, then albums, then artists);
 * with nothing matching word for word, its first song, else album, else artist.
 */
const ytTop = <S extends YtSong>(
  query: string,
  shown: YtSearchAnswer<S>,
): YtSearchTop<S> | null => {
  type Entry = SearchEntry & { readonly top: YtSearchTop<S> };
  const entries: Entry[] = [
    ...shown.artists.map((artist): Entry => ({
      kind: "artist",
      name: artist.name,
      top: { kind: "artist", artist },
    })),
    ...shown.albums.map((album): Entry => ({
      kind: "album",
      name: album.title,
      also: album.artists,
      top: { kind: "album", album },
    })),
    ...shown.songs.map((song): Entry => ({
      kind: "song",
      name: song.title,
      also: song.album === null ? song.artists : [...song.artists, song.album],
      top: { kind: "song", song },
    })),
  ];
  let ranked: Entry | null | undefined;
  const bestEntry = (): Entry | null => {
    if (ranked === undefined) ranked = createSearchIndex(entries).search(query).top;
    return ranked;
  };
  const named = topNamedSong(
    query,
    shown.songs,
    (song) => song,
    () => bestEntry()?.name ?? null,
  );
  if (named !== null) return { kind: "song", song: named };
  const best = bestEntry();
  if (best !== null) return best.top;
  const [song] = shown.songs;
  if (song !== undefined) return { kind: "song", song };
  const [album] = shown.albums;
  if (album !== undefined) return { kind: "album", album };
  const [artist] = shown.artists;
  return artist === undefined ? null : { kind: "artist", artist };
};

const QUIET = { ...NO_ANSWER, top: null, namedInLibrary: null };

/**
 * The segment the Library | Online toggle shows selected, or null with YT
 * Music off (no toggle): Online while YouTube Music is asked or shows, by the
 * user or on its own.
 */
export const ytSectionToggle = (section: YtSection<YtSong>): YtPick | null => {
  switch (section.status) {
    case "hidden":
      return null;
    case "idle":
      return section.pick ?? "library";
    case "offered":
      return "library";
    default:
      return "online";
  }
};

/**
 * What the section shows, or null when it's hidden or too little is typed:
 * YT Music's songs, artists and albums, each in its order, minus those the
 * Library already has, which already show as the Library's. While Library is
 * the toggle's segment, nothing.
 */
export const ytSectionView = <S extends YtSong>(
  section: YtSection<S>,
  library: YtSearchLibrary<S>,
): YtSectionView<S> | null => {
  switch (section.status) {
    case "hidden":
    case "idle":
      return null;
    case "offered":
      return { ...QUIET, note: null, loading: false, integrated: false };
    case "quiet":
      return { ...QUIET, note: section.reason, loading: false, integrated: false };
    case "loading":
      return { ...QUIET, note: null, loading: true, integrated: true };
    case "results": {
      const shown: YtSearchAnswer<S> = {
        songs: section.songs.filter((song) => !library.hasSong(song)),
        artists: section.artists.filter((artist) => !library.hasArtist(artist)),
        albums: section.albums.filter((album) => !library.hasAlbum(album)),
        playlists: section.playlists,
      };
      // YT Music's best result, the Library's songs included, may be one the Library has: its
      // copy is the top result then, also when the Library's search didn't list it ("mainchild",
      // a typo YouTube reads as "Manchild"; #2006).
      const best = ytTop(section.query, section);
      const namedInLibrary = best?.kind === "song" && library.hasSong(best.song) ? best.song : null;
      const top = namedInLibrary === null ? ytTop(section.query, shown) : null;
      // The line is about songs, artists and albums; the shelf shows either way.
      const note = !lacksMusic(shown)
        ? null
        : !lacksMusic(section)
          ? "allInLibrary"
          : shown.playlists.length === 0
            ? "noMatches"
            : null;
      return { ...shown, top, namedInLibrary, note, loading: false, integrated: true };
    }
  }
};

/** Whether [answer] has no song, artist or album (its community playlists aside). */
const lacksMusic = (answer: YtSearchAnswer<YtSong>): boolean =>
  answer.songs.length === 0 && answer.artists.length === 0 && answer.albums.length === 0;

/** Who asked YT Music, or null when it isn't asked (hidden, idle, or the Library's alone). */
const askedBy = <S extends YtSong>(state: YtSection<S>): YtAskedBy | null =>
  state.status === "hidden" || state.status === "idle" || state.status === "offered"
    ? null
    : state.by;

/** The segment the user picked since the field was last cleared, or null. */
const pickOf = <S extends YtSong>(state: YtSection<S>): YtPick | null => {
  switch (state.status) {
    case "hidden":
      return null;
    case "idle":
      return state.pick;
    case "offered":
      return state.picked ? "library" : null;
    default:
      return state.by === "user" ? "online" : null;
  }
};

/** The answer Online last showed, kept for showing again. */
const keptOf = <S extends YtSong>(state: YtSection<S>): YtKeptAnswer<S> | null => {
  if (state.status === "offered") return state.kept;
  if (state.status !== "results") return null;
  const { query, songs, artists, albums, playlists } = state;
  return { query, songs, artists, albums, playlists };
};

/** The Library's results for [query] alone; [picked] when Library is the user's pick. */
const offered = <S extends YtSong>(
  state: YtSection<S>,
  query: string,
  picked: boolean,
): YtSection<S> => {
  const kept = keptOf(state);
  if (
    state.status === "offered" &&
    state.query === query &&
    state.picked === picked &&
    state.kept === kept
  )
    return state;
  return { status: "offered", query, picked, kept };
};

/** Asks YT Music for [query] at once, as the user did by picking Online. */
const askedNow = <S extends YtSong>(query: string): YtSection<S> => ({
  status: "loading",
  query,
  by: "user",
  delayMs: 0,
});

/** What tapping a segment of the toggle does. */
const picked = <S extends YtSong>(state: YtSection<S>, pick: YtPick): YtSection<S> => {
  switch (state.status) {
    case "hidden":
      return state;
    case "idle":
      return state.pick === pick ? state : { status: "idle", pick };
    case "offered": {
      if (pick === "library") return offered(state, state.query, true);
      const { kept } = state;
      // Online again for the query its answer is kept for: shown again, not asked again.
      if (kept !== null && kept.query === state.query)
        return { status: "results", ...kept, by: "user" };
      return askedNow(state.query);
    }
    case "quiet":
      // Online on a failure asks again.
      return pick === "library" ? offered(state, state.query, true) : askedNow(state.query);
    case "loading":
    case "results":
      if (pick === "library") return offered(state, state.query, true);
      return state.by === "user" ? state : { ...state, by: "user" };
  }
};

export const stepYtSection = <S extends YtSong>(
  state: YtSection<S>,
  event: YtSectionEvent<S>,
): YtSection<S> => {
  switch (event.type) {
    case "typed": {
      if (!event.enabled) return YT_SECTION_HIDDEN;
      // Clearing the field puts the toggle back (on Online under Always); a pick holds until then.
      const pick =
        (event.query.trim() === "" ? null : pickOf(state)) ??
        (event.always === true ? "online" : null);
      const query = ytSearchQuery(event.query);
      if (query === null)
        return state.status === "idle" && state.pick === pick ? state : { status: "idle", pick };
      if (pick === "library") return offered(state, query, true);
      // Picked Online, it follows the query; on its own, only while the Library has nothing.
      const by = pick === "online" ? "user" : event.libraryHasResults === false ? "auto" : null;
      if (by === null) return offered(state, query, false);
      if (askedBy(state) === by && "query" in state && state.query === query) return state;
      return { status: "loading", query, by, delayMs: YT_SEARCH_DEBOUNCE_MS };
    }
    case "picked":
      return picked(state, event.pick);
    case "found":
      if (state.status !== "loading" || state.query !== event.query) return state;
      return {
        status: "results",
        query: event.query,
        songs: withSingle(
          event.query,
          withVideos(event.query, preferMostPlayed(event.query, event.songs), event.videos),
          event.single,
        ),
        artists: event.artists,
        albums: event.albums,
        playlists: event.playlists ?? [],
        by: state.by,
      };
    case "playlistsFound": {
      const { query, playlists } = event;
      if (playlists.length === 0) return state;
      if (state.status === "results" && state.query === query) return { ...state, playlists };
      // Library is picked: the answer Online would show again takes them.
      if (state.status === "offered" && state.kept?.query === query)
        return { ...state, kept: { ...state.kept, playlists } };
      return state;
    }
    case "failed":
      if (state.status !== "loading" || state.query !== event.query) return state;
      return { status: "quiet", query: event.query, reason: event.reason, by: state.by };
  }
};

/**
 * Whether Search reads the online page of the Library artist [name] that is
 * its top hit (null: the top hit isn't a Library artist), for that row's song
 * count: once YouTube Music's answer to the query shows, so a query still
 * being typed reads nothing. Not for names that aren't an artist's.
 */
export const ytSearchArtistReads = (section: YtSection<YtSong>, name: string | null): boolean =>
  section.status === "results" && name !== null && ytArtistQuery(name) !== null;

/** What a Search visit knows of its top-hit artists' online pages, by artist key (`identityKey`). */
export interface YtSearchArtistsKnown<S extends YtSong = YtSong> {
  /** The answers read, and when. */
  readonly answers: ReadonlyMap<string, { readonly saved: YtArtistSaved<S>; readonly at: number }>;
  /** The artists whose read failed: not read again until Online is tapped. */
  readonly failed: ReadonlySet<string>;
}

export const YT_SEARCH_ARTISTS_UNKNOWN: YtSearchArtistsKnown<never> = {
  answers: new Map(),
  failed: new Set(),
};

/** What happened to an artist's read, or Online was tapped (a failed read may be tried again). */
export type YtSearchArtistsEvent<S extends YtSong = YtSong> =
  | {
      readonly kind: "read";
      readonly key: string;
      readonly saved: YtArtistSaved<S>;
      readonly at: number;
    }
  | { readonly kind: "failed"; readonly key: string }
  | { readonly kind: "onlineTapped" };

/** What the visit knows after [event]. */
export const ytSearchArtistsKnownAfter = <S extends YtSong>(
  known: YtSearchArtistsKnown<S>,
  event: YtSearchArtistsEvent<S>,
): YtSearchArtistsKnown<S> => {
  switch (event.kind) {
    case "read":
      return {
        answers: new Map(known.answers).set(event.key, { saved: event.saved, at: event.at }),
        failed: known.failed,
      };
    case "failed":
      return { answers: known.answers, failed: new Set(known.failed).add(event.key) };
    case "onlineTapped":
      return known.failed.size === 0 ? known : { answers: known.answers, failed: new Set() };
  }
};

/**
 * The artist key whose online page Search reads now for its top-hit Library
 * artist [name] (`ytSearchArtistReads`), or null: not one read this visit,
 * nor one whose read failed (a refined query doesn't spend another request on
 * it; tapping Online does).
 */
export const ytSearchArtistToRead = (
  section: YtSection<YtSong>,
  name: string | null,
  known: YtSearchArtistsKnown,
): string | null => {
  if (name === null || !ytSearchArtistReads(section, name)) return null;
  const key = identityKey(name);
  return known.answers.has(key) || known.failed.has(key) ? null : key;
};

/**
 * The song count Search's row reads for its top-hit Library artist
 * ([artist]: their key and the Library's count): the merged count
 * (`ytSearchArtistSongs`) once their answer was read this visit, or null
 * while the Library's stands (no answer, Library selected, nothing it lacks).
 */
export const ytSearchTopArtistSongs = <S extends YtSong>(
  section: YtSection<S>,
  artist: { readonly artistKey: string; readonly songs: number },
  known: YtSearchArtistsKnown<S>,
  context: { readonly inLibrary: (song: S) => boolean },
): number | null => {
  const read = known.answers.get(artist.artistKey);
  if (read === undefined) return null;
  const songs = ytSearchArtistSongs(section, artist.songs, read.saved, {
    now: read.at,
    inLibrary: context.inLibrary,
  });
  return songs === artist.songs ? null : songs;
};

/**
 * The song count Search's row for its top-hit Library artist reads: with
 * Online selected and the artist's online answer [saved] standing (as their
 * page counts it, `ytArtistMergedSongCount`), the Library's [local] count plus
 * every song of theirs it lacks, each once; otherwise (Library selected, no
 * answer yet, no match, a failure) [local].
 */
export const ytSearchArtistSongs = <S extends YtSong>(
  section: YtSection<S>,
  local: number,
  saved: YtArtistSaved<S> | null,
  context: { readonly now: number; readonly inLibrary: (song: S) => boolean },
): number => {
  if (ytSectionToggle(section) !== "online") return local;
  return ytArtistMergedSongCount(local, saved, context);
};
