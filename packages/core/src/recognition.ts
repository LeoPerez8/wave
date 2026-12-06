/** Resolves a recognized song into the same songs playlists and playback already use. */
import { en, type Catalogue } from "./catalogueEn.ts";
import { ytDownloadActions, type YtDownloadAction, type YtDownloadStatus } from "./ytDownloads.ts";
import { splitCredit } from "./credits.ts";
import type { PlaylistSong, UnavailableSong, UnsearchedSong } from "./playlistEntries.ts";
import type { RecognizedSong } from "./recognize.ts";
import { spotifyYtMatch, type YtSongSearch } from "./spotifyImport.ts";
import {
  libraryFinder,
  recordingMatches,
  recordingNearlyMatches,
  joinArtists,
  type YtSong,
  type LibrarySongKey,
} from "./ytMusic.ts";

/** The Track fields recognition needs; a result preserves the caller's full row. */
export interface RecognizeTrack extends LibrarySongKey {
  readonly id: number;
  readonly album: string;
}

export type RecognizeResult<L extends RecognizeTrack = RecognizeTrack, S extends YtSong = YtSong> =
  | {
      readonly kind: "library";
      readonly track: L;
      readonly song: UnsearchedSong;
    }
  | { readonly kind: "stream"; readonly song: S }
  | { readonly kind: "unavailable"; readonly song: UnavailableSong }
  | { readonly kind: "unsearched"; readonly song: UnsearchedSong };

export type RecognizeLookup =
  "library" | "match" | "notFound" | "failed" | "disabled" | "cancelled";

export interface RecognizeResolution<
  L extends RecognizeTrack = RecognizeTrack,
  S extends YtSong = YtSong,
> {
  readonly kind: "resolved";
  readonly lookup: RecognizeLookup;
  readonly result: RecognizeResult<L, S>;
}

/**
 * Library first, without a duration tie-break. No answer asks for one Songs search;
 * disabled or failed answers keep an unsearched entry, and a completed search
 * keeps its first match or an unavailable entry. Nothing is persisted here.
 */
export const resolveRecognizedSong = <L extends RecognizeTrack, S extends YtSong = YtSong>(
  heard: RecognizedSong,
  library: readonly L[],
  answer?: YtSongSearch<S> | "disabled",
): RecognizeResolution<L, S> | { readonly kind: "search"; readonly query: string } => {
  const song: UnsearchedSong = {
    title: heard.title,
    artists: splitCredit(heard.artist),
    album: heard.album,
    durationMs: null,
    artworkUrl: heard.coverUrl,
  };
  const track = libraryFinder(library)(song);
  if (track === null) {
    if (answer !== undefined && answer !== "disabled" && answer.ok) {
      const asLibrary = (candidate: S) => ({
        title: candidate.title,
        artist: joinArtists(candidate.artists),
        durationMs: candidate.durationMs ?? 0,
      });
      // A title a letter off (Shazam's "The Way I Ware") counts only once no result matches exactly.
      const found =
        answer.songs.find((candidate) =>
          candidate.videoType === "MUSIC_VIDEO_TYPE_OMV"
            ? spotifyYtMatch(song, [candidate], true) !== null
            : candidate.videoType !== "MUSIC_VIDEO_TYPE_UGC" &&
              recordingMatches(asLibrary(candidate), song),
        ) ??
        answer.songs.find(
          (candidate) =>
            candidate.videoType !== "MUSIC_VIDEO_TYPE_UGC" &&
            recordingNearlyMatches(asLibrary(candidate), song),
        );
      if (found)
        return { kind: "resolved", lookup: "match", result: { kind: "stream", song: found } };
      return {
        kind: "resolved",
        lookup: "notFound",
        result: { kind: "unavailable", song: { ...song, reason: "notFound" } },
      };
    }
    if (answer !== undefined)
      return {
        kind: "resolved",
        lookup:
          answer === "disabled" || (!answer.ok && answer.reason === "disabled")
            ? "disabled"
            : "failed",
        result: { kind: "unsearched", song },
      };
    return { kind: "search", query: `${heard.title} ${heard.artist}` };
  }
  return {
    kind: "resolved",
    lookup: "library",
    result: {
      kind: "library",
      track,
      song: {
        ...song,
        title: track.title,
        artists: splitCredit(track.artist),
        album: track.album,
        durationMs: track.durationMs,
      },
    },
  };
};

/** Actions shared by the result card and any other Recognize entry point. */
export type RecognizeResultAction =
  | "play"
  | "playNext"
  | "addToPlaylist"
  | "favorite"
  | "unfavorite"
  | "goToAlbum"
  | YtDownloadAction
  | "listenAgain";

export interface RecognizeResultOptions {
  readonly ytMusic: boolean;
  readonly status?: YtDownloadStatus | null;
  readonly inLibrary?: boolean;
  /** The song has its star, so the result offers taking it off. */
  readonly starred?: boolean;
}

export const recognizeResultActions = (
  result: RecognizeResult,
  { ytMusic, status = null, inLibrary = false, starred = false }: RecognizeResultOptions,
): readonly RecognizeResultAction[] => {
  const playable = result.kind === "library" || (result.kind === "stream" && ytMusic);
  const play: RecognizeResultAction[] = playable ? ["play", "playNext"] : [];
  const more: RecognizeResultAction[] =
    result.kind === "library"
      ? ["goToAlbum"]
      : result.kind === "stream" && ytMusic
        ? ytDownloadActions(status, { inLibrary })
        : [];
  // A star needs a song Wave can play: the Library's, or YT Music's while it's on.
  const star: RecognizeResultAction[] = playable ? [starred ? "unfavorite" : "favorite"] : [];
  return [...play, "addToPlaylist", ...star, ...more, "listenAgain"];
};

/** The star button of the tile's match notification: its label, and the star a tap asks for. */
export interface RecognizeTileFavorite {
  readonly label: string;
  /** A tap stars the song (Favorite), or unstars it (Remove from Favorites). */
  readonly on: boolean;
}

/**
 * The match notification's star button, as the song's star reads now. None for a result
 * that offers no star (`recognizeResultActions`).
 */
export const recognizeTileFavorite = (
  result: RecognizeResult,
  options: Pick<RecognizeResultOptions, "ytMusic" | "starred">,
  catalogue: Catalogue = en,
): RecognizeTileFavorite | null => {
  const actions = recognizeResultActions(result, options);
  const labels = catalogue.itemActions.labels;
  if (actions.includes("favorite")) return { label: labels.favorite, on: true };
  if (actions.includes("unfavorite")) return { label: labels.unfavorite, on: false };
  return null;
};

/**
 * The match notification's Play button: its label, or null for a result the card can't play
 * (`recognizeResultActions`). A tap plays the song as the card's Play does.
 */
export const recognizeTilePlay = (
  result: RecognizeResult,
  options: Pick<RecognizeResultOptions, "ytMusic">,
  catalogue: Catalogue = en,
): string | null =>
  recognizeResultActions(result, options).includes("play") ? catalogue.playbackText.play : null;

/** Actions for a Genius Lyrics result's long-press menu. */
export type GeniusLyricsResultAction =
  Exclude<RecognizeResultAction, "listenAgain"> | "openInGenius";

/**
 * A Genius hit uses Recognize's resolved-song actions, without the recognition-only
 * Listen Again entry, and keeps its source page available at the end.
 */
export const geniusLyricsResultActions = (
  result: RecognizeResult,
  options: RecognizeResultOptions,
): readonly GeniusLyricsResultAction[] => [
  ...recognizeResultActions(result, options).filter(
    (action): action is Exclude<RecognizeResultAction, "listenAgain"> => action !== "listenAgain",
  ),
  "openInGenius",
];

/** A Genius Lyrics result menu's entry labels in [catalogue]'s language. */
export const geniusLyricsResultActionLabels = (
  catalogue: Catalogue = en,
): Readonly<Record<GeniusLyricsResultAction, string>> => {
  const text = catalogue.playbackText;
  return {
    play: text.play,
    playNext: text.playNext,
    addToPlaylist: text.addToPlaylist,
    favorite: catalogue.itemActions.labels.favorite,
    unfavorite: catalogue.itemActions.labels.unfavorite,
    goToAlbum: text.goToAlbum,
    download: text.download,
    cancelDownload: text.cancelDownload,
    retryDownload: text.retryDownload,
    openInGenius: text.openInGenius,
  };
};

/** The picker and one-tap saves both take the existing playlist entry union. */
export const recognizePlaylistSong = <L extends RecognizeTrack, S extends YtSong>(
  result: RecognizeResult<L, S>,
): PlaylistSong<S> => {
  switch (result.kind) {
    case "library":
      return { source: "library", trackId: result.track.id };
    case "stream":
      return { source: "stream", song: result.song };
    case "unavailable":
      return { source: "unavailable", song: result.song };
    case "unsearched":
      return { source: "unsearched", song: result.song };
  }
};
