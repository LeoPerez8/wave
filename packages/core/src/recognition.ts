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

/** What was heard as a song nothing has searched yet. */
export const heardSong = (heard: RecognizedSong): UnsearchedSong => ({
  title: heard.title,
  artists: splitCredit(heard.artist),
  album: heard.album,
  durationMs: null,
  artworkUrl: heard.coverUrl,
});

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
  const song = heardSong(heard);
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

/**
 * Actions shared by the result card and any other Recognize entry point: a song's menu
 * entries of the same name, then Search in Wave and Listen Again.
 */
export type RecognizeResultAction =
  | "play"
  | "playNext"
  | "addToQueue"
  | "magicQueue"
  | "addToPlaylist"
  | "favorite"
  | "unfavorite"
  | "goToAlbum"
  | "goToArtist"
  | "related"
  | "editSong"
  | "share"
  | "searchInWave"
  | YtDownloadAction
  | "listenAgain";

export interface RecognizeResultOptions {
  readonly ytMusic: boolean;
  readonly status?: YtDownloadStatus | null;
  readonly inLibrary?: boolean;
  /** The song has its star, so the result offers taking it off. */
  readonly starred?: boolean;
  /**
   * The song's menu has Go to Album now: it has an album (a YT Music song's opens on YouTube
   * Music), and it isn't the page you're on. Left out, no Go to Album.
   */
  readonly album?: boolean;
  /**
   * The song's menu has Go to Artist now: its artists lead somewhere other than the page
   * you're on. Left out, no Go to Artist.
   */
  readonly artist?: boolean;
}

/**
 * What a recognized song offers, in its menu's order. A song Wave can play (the Library's,
 * or YT Music's while it's on) offers the menu's song actions, with Magic Queue and Related
 * only while YT Music is on, and Go to Album and Go to Artist only where its menu has them now
 * ([album], [artist]); a YT Music song with YT Music off keeps what needs no YouTube
 * Music. Download and its Cancel / Retry stay for a YT Music song, which isn't on the phone
 * yet. A song not found online, or unsearched, offers only Search in Wave and Listen Again.
 */
export const recognizeResultActions = (
  result: RecognizeResult,
  {
    ytMusic,
    status = null,
    inLibrary = false,
    starred = false,
    album = false,
    artist = false,
  }: RecognizeResultOptions,
): readonly RecognizeResultAction[] => {
  if (result.kind === "unavailable" || result.kind === "unsearched")
    return ["searchInWave", "listenAgain"];
  const library = result.kind === "library";
  const playable = library || ytMusic;
  const actions: RecognizeResultAction[] = [];
  if (playable) actions.push("play", "playNext", "addToQueue");
  if (playable && ytMusic) actions.push("magicQueue");
  actions.push("addToPlaylist");
  // A star needs a song Wave can play: the Library's, or YT Music's while it's on.
  if (playable) actions.push(starred ? "unfavorite" : "favorite");
  // Each Go to shows only where the song's menu has it ([album], [artist]), so it never does nothing.
  if (album && playable) actions.push("goToAlbum");
  if (artist && playable) actions.push("goToArtist");
  if (playable && ytMusic) actions.push("related");
  actions.push("editSong", "share", "searchInWave");
  if (!library && ytMusic) actions.push(...ytDownloadActions(status, { inLibrary }));
  actions.push("listenAgain");
  return actions;
};

/** What Search in Wave types into Search's field: the song's title and its main artist. */
export const recognizeSearchQuery = (result: RecognizeResult | RecognizedSong): string => {
  const { title, artists } =
    "song" in result ? result.song : { title: result.title, artists: [result.artist] };
  const main = artists.flatMap((credit) => splitCredit(credit))[0];
  return main === undefined ? title : `${title} ${main}`;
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

/** What only Recognize's card offers: a Genius result is already in Search, and heard nothing. */
type RecognizeOnlyAction = "listenAgain" | "searchInWave";

/** Actions for a Genius Lyrics result's long-press menu. */
export type GeniusLyricsResultAction =
  Exclude<RecognizeResultAction, RecognizeOnlyAction> | "openInGenius";

/**
 * A Genius hit uses Recognize's resolved-song actions, without Listen Again (nothing was
 * heard) and Search in Wave (the menu is already in Search), and keeps its source page
 * available at the end.
 */
export const geniusLyricsResultActions = (
  result: RecognizeResult,
  options: RecognizeResultOptions,
): readonly GeniusLyricsResultAction[] => [
  ...recognizeResultActions(result, options).filter(
    (action): action is Exclude<RecognizeResultAction, RecognizeOnlyAction> =>
      action !== "listenAgain" && action !== "searchInWave",
  ),
  "openInGenius",
];

/** The song entries' labels, the song menu's own, in [catalogue]'s language. */
const songActionLabels = (
  catalogue: Catalogue,
): Readonly<Record<Exclude<RecognizeResultAction, RecognizeOnlyAction>, string>> => {
  const text = catalogue.playbackText;
  const labels = catalogue.itemActions.labels;
  return {
    play: text.play,
    playNext: text.playNext,
    addToQueue: labels.addToQueue,
    magicQueue: labels.magicQueue,
    addToPlaylist: text.addToPlaylist,
    favorite: labels.favorite,
    unfavorite: labels.unfavorite,
    goToAlbum: text.goToAlbum,
    goToArtist: labels.goToArtist,
    related: labels.related,
    editSong: labels.editSong,
    share: labels.share,
    download: text.download,
    cancelDownload: text.cancelDownload,
    retryDownload: text.retryDownload,
  };
};

/** A Recognize result's entry labels in [catalogue]'s language. */
export const recognizeResultActionLabels = (
  catalogue: Catalogue = en,
): Readonly<Record<RecognizeResultAction, string>> => ({
  ...songActionLabels(catalogue),
  searchInWave: catalogue.playbackText.searchInWave,
  listenAgain: catalogue.playbackText.listenAgain,
});

/** A Genius Lyrics result menu's entry labels in [catalogue]'s language. */
export const geniusLyricsResultActionLabels = (
  catalogue: Catalogue = en,
): Readonly<Record<GeniusLyricsResultAction, string>> => ({
  ...songActionLabels(catalogue),
  openInGenius: catalogue.playbackText.openInGenius,
});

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
