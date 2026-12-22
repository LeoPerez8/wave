/**
 * The song menu entries Recognize's card and a Genius result's menu offer beside their own
 * (docs/spec.md, Recognize, Result actions; #1845): each runs as the song menu's entry of the
 * same name does for that kind of song, a Library song's (`itemActionPress`) or a YT Music
 * song's (`runYtSongAction`), and Related plays the song as a Search tap does, then opens Now
 * Playing on its Related view. Search in Wave opens Search on the song.
 */
import {
  itemActions,
  recognizeResultActionLabels,
  recognizeSearchQuery,
  type ItemAction,
  type RecognizeResult,
  type RecognizeResultAction,
} from "@wave/core";
import type { ArtistRow, SongRow } from "@wave/client";

import { libraryReleaseSong, streamedReleaseSong } from "@/library/releaseSong";
import { releaseDateMenuLabel } from "@/library/ReleaseDateSheet";
import { RECOGNIZED_SONGS_PATH } from "@/library/recognizedSongs";
import { currentPath } from "@/library/routes";
import { router } from "@/lib/timingRouter";
import { currentLocalisation, type Localisation } from "@/localisation/localisation";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { leaveNowPlayingFor } from "@/nowPlaying/leaveNowPlaying";
import { openRelated } from "@/nowPlaying/openRelated";
import { showError } from "@/overlay/alert";
import { targetFacts, tracksTarget } from "@/playback/actionTargets";
import { itemActionPress } from "@/playback/itemActions";
import { playSearchSong } from "@/search/playSearchSong";
import type { ResultSong } from "@/search/rows";
import { openSearch } from "@/search/queryRequest";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { runYtSongAction, ytSongGoToNow } from "@/ytmusic/YtSongActions";

type Result = RecognizeResult<SongRow, NativeYtSong>;

/** The entries run here; the card and the Genius menu run the rest themselves. */
export type RecognizedSongAction = Extract<
  RecognizeResultAction,
  | "addToQueue"
  | "magicQueue"
  | "goToAlbum"
  | "goToArtist"
  | "related"
  | "releaseDate"
  | "share"
  | "searchInWave"
>;

const SONG_ACTIONS: ReadonlySet<RecognizeResultAction> = new Set<RecognizedSongAction>([
  "addToQueue",
  "magicQueue",
  "goToAlbum",
  "goToArtist",
  "related",
  "releaseDate",
  "share",
  "searchInWave",
]);

export const isRecognizedSongAction = (
  action: RecognizeResultAction,
): action is RecognizedSongAction => SONG_ACTIONS.has(action);

/** Whether [action] keeps the card open: a queue entry, as Play Next does. */
export const keepsCardOpen = (action: RecognizedSongAction): boolean => action === "addToQueue";

const NO_FAVORITES: ReadonlySet<number> = new Set();
const nothing = (): void => undefined;

const find = () => null;

/** A Library song's long-press menu, planned now as it plans it. */
const libraryMenuNow = (track: SongRow) => {
  const target = tracksTarget([{ song: track }]);
  const here = currentPath();
  const entries = itemActions<ArtistRow>({
    kind: "track",
    items: targetFacts(target, NO_FAVORITES, find),
    surface: "menu",
    here,
    ytMusic: ytMusicEnabled(),
  });
  return { target, here, entries };
};

/** A Library song's menu entry for [action], planned now as its long-press menu plans it. */
const runLibraryAction = (track: SongRow, action: ItemAction): void => {
  const { target, here, entries } = libraryMenuNow(track);
  const entry = entries.find((planned) => planned.action === action);
  if (entry !== undefined)
    itemActionPress({ target, surface: "menu", finish: nothing, here, find })(entry)();
};

/**
 * Whether [result]'s song menu, planned now, has Go to Album and Go to Artist (Core's
 * `recognizeResultActions` options): the card and the Genius menu offer them only then, as
 * those entries run through that menu (none for the album or artist page you're on, a song
 * with no album, or artists with nowhere to lead).
 */
export const recognizedGoTo = (result: Result): { album: boolean; artist: boolean } => {
  if (result.kind === "stream") return ytSongGoToNow(result.song);
  if (result.kind !== "library") return { album: false, artist: false };
  const { entries } = libraryMenuNow(result.track);
  return {
    album: entries.some(({ action }) => action === "goToAlbum"),
    artist: entries.some(({ action }) => action === "goToArtist"),
  };
};

/** See recognized songs: their page, in sight, and not again over itself. */
export const openRecognizedSongs = (): void =>
  leaveNowPlayingFor(() => {
    if (currentPath() !== RECOGNIZED_SONGS_PATH) router.push(RECOGNIZED_SONGS_PATH);
  });

/** Runs [action] for [result]; whoever offered it has closed what needs closing. */
export const runRecognizedSongAction = (action: RecognizedSongAction, result: Result): void => {
  if (action === "searchInWave") {
    openSearch(recognizeSearchQuery(result));
    return;
  }
  const song: ResultSong | null =
    result.kind === "library"
      ? { source: "library", track: result.track }
      : result.kind === "stream"
        ? { source: "stream", song: result.song }
        : null;
  if (song === null) return;
  if (action === "related") {
    // A Search tap's play: the song with its related songs after it, then the Related view.
    void playSearchSong(song)
      .then(openRelated)
      .catch((error: unknown) =>
        showError(currentLocalisation().strings.playbackText.couldntPlayTheSong, error),
      );
    return;
  }
  if (song.source === "library") runLibraryAction(song.track, action);
  else runYtSongAction(song.song, action);
};

/**
 * [action]'s label for [result] in [localisation]'s language (the screen's `useLocalisation`,
 * so a row follows a language change): the song menu's, so Release Date says the date the song
 * has, as the menu's entry does.
 */
export const recognizedActionLabel = (
  action: RecognizeResultAction,
  result: Result,
  localisation: Localisation,
): string => {
  if (action === "releaseDate" && result.kind === "library")
    return releaseDateMenuLabel(libraryReleaseSong(result.track), localisation);
  if (action === "releaseDate" && result.kind === "stream")
    return releaseDateMenuLabel(streamedReleaseSong(result.song), localisation);
  return recognizeResultActionLabels(localisation.strings)[action];
};
