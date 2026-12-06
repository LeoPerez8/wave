import {
  recognizeTileFavorite,
  recognizeTileNotice,
  recognizeTilePlay,
  recognizeMatchResult,
  type RecognizeMatch,
  type RecognizeResult,
  type RecognizeTileFavorite,
} from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { recognizeTile, recognizeTileFavorites, reportCardSession } from "@/native/waveRecognize";

import { libraryListQueries } from "@/library/hooks";
import { appRuntime } from "@/library/runtime";
import type { SongRow } from "@wave/client";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { appLog } from "@/log/appLog";
import { playSongs, playYtSongs } from "@/playback/actions";
import { ytMusicEnabled } from "@/settings/ytMusic";

import { hasMicrophone } from "./microphone";
import { recognizeDeps } from "./recognizeDeps";
import { currentRecognizedStarred, recognizedSong, starRecognized } from "./recognizedStar";
import {
  followRecognizeTile,
  trackCardSessions,
  type RecognizeTileFollow,
  type RecognizeTileView,
} from "./recognizeTile";
import { followRecognizeTileFavorites } from "./recognizeTileFavorite";

let following: ReturnType<typeof followRecognizeTile<SongRow, NativeYtSong>> | null = null;
let followingFavorites = false;

type Result = RecognizeResult<SongRow, NativeYtSong>;

/** The match notification's star button for [result], as the song's star reads now. */
const tileFavorite = async (result: Result): Promise<RecognizeTileFavorite | null> => {
  const song = recognizedSong(result);
  return recognizeTileFavorite(
    result,
    { ytMusic: ytMusicEnabled(), starred: song !== null && (await currentRecognizedStarred(song)) },
    currentLocalisation().strings,
  );
};

/** The match notification's Play button for [result], while the card would offer Play. */
const tilePlay = (result: Result): string | null =>
  recognizeTilePlay(result, { ytMusic: ytMusicEnabled() }, currentLocalisation().strings);

/** Plays [result]'s song as the card's Play does: only that song, in Search context. */
const playRecognized = async (result: Result): Promise<void> => {
  if (tilePlay(result) === null) return;
  if (result.kind === "library") await playSongs([result.track], 0, { kind: "search", id: null });
  else if (result.kind === "stream")
    await playYtSongs([result.song], 0, { kind: "search", id: null });
};

/**
 * Follows the tile from the app services, so a tap finds JS however it started. There's
 * no screen to ask for the microphone on: without it the session ends as denied.
 */
export const startRecognizeTile = (): void => {
  if (recognizeTile === null || following !== null) return;
  following = followRecognizeTile(
    recognizeTile,
    {
      ...recognizeDeps(recognizeTile.capture),
      library: () => appRuntime.runPromise(libraryListQueries.songs.read),
      microphone: async () => ((await hasMicrophone()) ? "granted" : "denied"),
      favorite: tileFavorite,
      play: tilePlay,
      logTap: (line) => appLog("info", "WaveRecognize", line),
    },
    (card) => recognizeTileNotice(card, currentLocalisation().strings),
  );
  startRecognizeTileFavorites();
};

/** Follows the match notification's star and Play buttons, so a tap acts without opening Wave. */
const startRecognizeTileFavorites = (): void => {
  if (recognizeTileFavorites === null || followingFavorites) return;
  followingFavorites = true;
  followRecognizeTileFavorites<SongRow, NativeYtSong>(recognizeTileFavorites, {
    result: recognizeTileResult,
    // Only while the card would offer the star: a streamed song needs YT Music on.
    star: async (result, on) => {
      const song = recognizedSong(result);
      const offered = recognizeTileFavorite(result, { ytMusic: ytMusicEnabled(), starred: false });
      if (song !== null && offered !== null) await starRecognized(song, on, "notification");
    },
    play: playRecognized,
    favorite: tileFavorite,
    log: (level, line) => appLog(level, "WaveRecognize", line),
  });
};

/** Hands tap [tap]'s tile session to the card the Listening notification opens. */
export const followRecognizeTileSession = (
  tap: number,
  view: RecognizeTileView<SongRow, NativeYtSong>,
): RecognizeTileFollow<SongRow, NativeYtSong> => following?.follow(tap, view) ?? { kind: "none" };

/** Whether the card the Listening notification's tap [tap] opens would have a session to show. */
export const recognizeTileSessionOpens = (tap: number): boolean => following?.opens(tap) ?? false;

/** Logs why the Listening notification's tap [tap] opened no card. */
export const logRecognizeTileDrop = (tap: number): void =>
  appLog(
    "warn",
    "WaveRecognize",
    `Listening… tap opened no card: ${following?.explain(tap) ?? "the tile follower hasn't started"}`,
  );

/** Ends a tile session still listening, with no result. */
export const cancelRecognizeTile = (): void => following?.cancel();

export const trackCardSession = trackCardSessions(reportCardSession);

/** Reuses a live lookup, or reads the notification's kept answer without searching. */
export const recognizeTileResult = async (match: RecognizeMatch<NativeYtSong>) => {
  startRecognizeTile();
  if (following !== null) return following.result(match);
  const library = await appRuntime.runPromise(libraryListQueries.songs.read).catch(() => []);
  return recognizeMatchResult(match, library);
};
