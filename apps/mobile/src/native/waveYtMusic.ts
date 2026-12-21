import type {
  DiscoverRadioSong,
  HostNetworkUse,
  YtArtistAlbum,
  YtCommunityPlaylist,
  YtArtistCandidate,
  YtArtistPage,
  YtPlaylist,
  YtPlaylistFirstPage,
  YtPlaylistPage,
  YtPlaylistPrivacy,
  YtAccountHome,
  YtLibraryPlaylist,
  YtRadioStart,
  YtSession,
  YtSong,
} from "@wave/core";
import { NativeModule, requireNativeModule } from "expo";

import type { NativeArtwork } from "./waveNative";

/** A song YT Music found, as the native parser reads it. */
export interface NativeYtSong extends YtSong {
  /** The album's YT Music browse id (`MPREb_…`), for its tracklist and year. */
  readonly albumId: string | null;
}

/**
 * An artist page as the native parser reads it: top songs, albums, singles and
 * the playlist of every song of theirs (Core's `YtArtistPage`).
 */
export type NativeYtArtistPage = YtArtistPage<NativeYtSong>;

/** One row of a YouTube Music chart: its place (1 is the top) and its song. */
export interface NativeYtChartEntry {
  readonly position: number;
  readonly song: NativeYtSong;
}

/**
 * A YT Music playlist's first page: its head, that page's songs and the token
 * for the next page (Core's `YtPlaylistFirstPage`). Songs YouTube Music greys
 * out (removed, blocked in the country) are left out.
 */
export type NativeYtPlaylistPage = YtPlaylistFirstPage<NativeYtSong>;

/** A later page of a YT Music playlist and the token for the next (Core's `YtPlaylistPage`). */
export type NativeYtPlaylistMore = YtPlaylistPage<NativeYtSong>;

/** A whole YT Music playlist as Core's `readYtPlaylist` reads it from those pages. */
export type NativeYtPlaylist = YtPlaylist<NativeYtSong>;

/** One page of song results; [continuation] asks for the next one. */
export interface NativeYtSearchPage {
  readonly songs: readonly NativeYtSong[];
  readonly continuation: string | null;
}

/** A song of YouTube Music's radio, which plays music videos too (Core's `DiscoverRadioSong`). */
export interface NativeYtRadioSong extends NativeYtSong, DiscoverRadioSong {}

/** A page of a radio, in the order it plays, and the token for the next. */
export interface NativeYtRadioPage {
  readonly songs: readonly NativeYtRadioSong[];
  readonly continuation: string | null;
}

/** An artist radio's first page, read from their page, and where it started (Core's `YtRadioStart`). */
export interface NativeYtArtistRadio extends NativeYtRadioPage {
  readonly start: YtRadioStart;
}

/**
 * A song's Related tab (YouTube Music's watch page): its songs ("You might
 * also like") and similar artists, in the tab's order.
 */
export interface NativeYtRelated {
  readonly songs: readonly NativeYtSong[];
  readonly artists: readonly YtArtistCandidate[];
}

/**
 * The codes a YT Music request rejects with: no network, YouTube answered
 * with an error or something unreadable, YT Music is off in Settings, or a
 * request that needs the account's session (the library) has none YouTube
 * accepts.
 */
export type YtErrorCode =
  "ERR_YT_OFFLINE" | "ERR_YT_FAILED" | "ERR_YT_NOT_FOUND" | "ERR_YT_DISABLED" | "ERR_YT_SIGNED_OUT";

type WaveYtMusicEvents = {
  /** The session changed natively: YouTube ended it during a request, say. */
  onSessionChanged: (session: YtSession) => void;
};

/** An entry of a playlist the account made: the song's video id and the entry's own id. */
export interface NativeYtOwnEntry {
  readonly videoId: string;
  readonly setVideoId: string;
}

/**
 * A playlist the account made: who sees it (`PRIVATE`, `UNLISTED` or
 * `PUBLIC`; null when its page didn't say) and its entries in order.
 */
export interface NativeYtOwnPlaylist {
  readonly privacy: string | null;
  readonly entries: readonly NativeYtOwnEntry[];
}

/** One change to a playlist the account made, applied in order (`editPlaylist`). */
export type NativeYtPlaylistEdit =
  | { readonly kind: "add"; readonly videoId: string }
  | { readonly kind: "remove"; readonly videoId: string; readonly setVideoId: string }
  /** Moves the entry right before the entry [before], or to the end for null. */
  | { readonly kind: "move"; readonly setVideoId: string; readonly before: string | null }
  | { readonly kind: "rename"; readonly title: string }
  /** Sets who sees it. */
  | { readonly kind: "privacy"; readonly privacy: YtPlaylistPrivacy };

declare class WaveYtMusicModule extends NativeModule<WaveYtMusicEvents> {
  /**
   * Turns YT Music on or off. Off, every request rejects with
   * `ERR_YT_DISABLED` before reaching the network. Kept natively, so the
   * playback service knows too.
   */
  setEnabled(on: boolean): void;
  isEnabled(): boolean;
  /**
   * A new network meter's id: the reads given it (artist search, artist
   * page, radios) count their requests and bytes on the wire on it.
   */
  startNetworkMeter(): string;
  /** What the meter [id] counted, ending it (nothing for one already taken). */
  takeNetworkUse(id: string): HostNetworkUse;
  /**
   * Hands over the day's Wi-Fi pre-download list (Core's `mixPreDownload`;
   * empty for none): a native job fetches those songs into the audio cache
   * on an unmetered network with battery not low, without JS. Handing over
   * the same list again does nothing.
   */
  schedulePreDownload(videoIds: readonly string[]): Promise<void>;
  /** The video ids whose audio the audio cache holds whole: the songs that play offline. */
  cachedVideos(): Promise<readonly string[]>;
  /** Songs on YT Music for [query] (YouTube Music's "Songs" filter). */
  searchVideos(query: string): Promise<NativeYtSearchPage>;
  searchSongs(query: string): Promise<NativeYtSearchPage>;
  /** Artists on YT Music named like [query] (YouTube Music's "Artists" filter), in its order. */
  searchArtists(query: string, meter?: string): Promise<readonly YtArtistCandidate[]>;
  /** Albums, singles and EPs on YT Music for [query] (YouTube Music's "Albums" filter), in its order. */
  searchAlbums(query: string): Promise<readonly YtArtistAlbum[]>;
  /** Community playlists on YT Music for [query] (YouTube Music's "Community playlists" filter), in its order. */
  searchCommunityPlaylists(query: string): Promise<readonly YtCommunityPlaylist[]>;
  /** The artist page [browseId] (`UC…`): their top songs, albums, singles and songs playlist. */
  artist(browseId: string, meter?: string): Promise<NativeYtArtistPage>;
  /**
   * The top artists of YouTube Music's charts page, in the chart's order:
   * read signed out, without a country, so YouTube Music picks one.
   */
  chartArtists(meter?: string): Promise<readonly YtArtistCandidate[]>;
  /**
   * YouTube Music's weekly global chart (its songs chart, else its
   * music-videos chart), read signed out: each row with its place, in the
   * chart's order. A row it can't play is left out and keeps its place.
   */
  globalChart(meter?: string): Promise<readonly NativeYtChartEntry[]>;
  /**
   * The shelves of playlists on the signed-in account's YouTube Music home
   * (`FEmusic_home`, its first pages), in its order, and the account they
   * were read as; songs, albums, mixes and artists are discarded natively.
   * Rejects with `ERR_YT_SIGNED_OUT` without a session YouTube accepts, and
   * with `ERR_YT_FAILED` past its deadline (natively, so no page is read after).
   */
  homePlaylistShelves(meter?: string): Promise<YtAccountHome>;
  /** The playlist [playlistId] (without `VL`): its head and its first page of songs. */
  playlist(playlistId: string): Promise<NativeYtPlaylistPage>;
  /** The playlist page a first page's (or a later page's) [continuation] leads to. */
  playlistMore(continuation: string): Promise<NativeYtPlaylistMore>;
  /**
   * The playlists in the signed-in account's library (`FEmusic_liked_playlists`,
   * every page), in YouTube Music's order. Rejects with `ERR_YT_SIGNED_OUT`
   * signed out, or when YouTube no longer accepts the session (which then expires).
   */
  libraryPlaylists(): Promise<readonly YtLibraryPlaylist[]>;
  /**
   * The entries of the account's playlist [playlistId], every page; null
   * when it was deleted or isn't the account's. Rejects with
   * `ERR_YT_SIGNED_OUT` without a session YouTube accepts.
   */
  ownPlaylist(playlistId: string): Promise<NativeYtOwnPlaylist | null>;
  /**
   * Makes a playlist [title] on the account holding [videoIds] in order,
   * seen by [privacy] (unlisted shared, private exported); resolves its id.
   */
  createPlaylist(
    title: string,
    videoIds: readonly string[],
    privacy: YtPlaylistPrivacy,
  ): Promise<string>;
  /** Applies [edits] to the account's playlist [playlistId], in order, in one request. */
  /** Adds a like on the signed-in account. Never unlikes. */
  like(videoId: string): Promise<void>;
  editPlaylist(playlistId: string, edits: readonly NativeYtPlaylistEdit[]): Promise<void>;
  /** The first page of the radio YouTube Music plays after the song [videoId] (it first). */
  songRadio(videoId: string, meter?: string): Promise<NativeYtRadioPage>;
  /**
   * The first page of the radio of the artist whose page is [browseId]
   * (`UC…`), read from the page, with where it started.
   */
  artistRadio(browseId: string, meter?: string): Promise<NativeYtArtistRadio>;
  /**
   * The first page of an artist's radio from where [artistRadio] found it
   * starts ([playlistId], [params]), without reading their page: rejects
   * with `ERR_YT_FAILED` when YouTube Music no longer starts one there.
   */
  startedRadio(
    playlistId: string,
    params: string | null,
    meter?: string,
  ): Promise<NativeYtRadioPage>;
  /** The radio page a radio page's [continuation] leads to. */
  radioMore(continuation: string, meter?: string): Promise<NativeYtRadioPage>;
  /**
   * The songs and similar artists of the Related tab of the song
   * [videoId]'s watch page (both empty for a song without one). Needs no sign-in.
   */
  related(videoId: string, meter?: string): Promise<NativeYtRelated>;
  /**
   * Caches a YT Music song's cover from [url] beside the Library's artwork, so
   * the player, the notification and Auto show it as they do a Library
   * track's, and Now Playing takes its tint.
   */
  cacheArtwork(url: string): Promise<NativeArtwork>;
  /**
   * The saved session, without asking YouTube. Its credentials stay native;
   * JS only learns whose account it is.
   */
  session(): Promise<YtSession>;
  /** The session after asking YouTube whose it is; as it was when there's no answer. */
  checkSession(): Promise<YtSession>;
  /**
   * Opens Google's sign-in page over Wave. Resolves the signed-in session,
   * or null when the owner backs out; rejects with an `ERR_YT_*` code when
   * YouTube doesn't confirm the account.
   */
  signIn(email: string | null): Promise<YtSession | null>;
  /** Forgets the session and clears the sign-in web view's cookies and storage. */
  signOut(): Promise<YtSession>;
}

/** YT Music through innertubex (`modules/wave-native`, package `yt`). */
export const WaveYtMusic = requireNativeModule<WaveYtMusicModule>("WaveYtMusic");

/** The reason a YT Music request failed, from its rejection. */
export const ytErrorCode = (error: unknown): YtErrorCode => {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "ERR_YT_OFFLINE" ||
    code === "ERR_YT_NOT_FOUND" ||
    code === "ERR_YT_DISABLED" ||
    code === "ERR_YT_SIGNED_OUT"
    ? code
    : "ERR_YT_FAILED";
};
