import {
  readRecognizeMatch,
  type RecognizeMatch,
  type RecognizeResult,
  type RecognizeTileFavorite,
  type RecognizeTrack,
  type YtSong,
} from "@wave/core";

/**
 * The match notification's star and Play buttons, native's half
 * (`recognize/RecognizeFavoriteService.kt`).
 */
export interface RecognizeTileFavoriteNative {
  /**
   * Takes the tap waiting for JS, if one is: its id, the kept match, and the star it asks for,
   * or [play] for a tap on Play (absent in an APK from before Play).
   */
  readonly take: () => {
    readonly tap: number;
    readonly match: string;
    readonly on: boolean;
    readonly play?: boolean;
  } | null;
  /** A tap is waiting; returns the unsubscribe. */
  readonly onRequested: (listener: () => void) => () => void;
  /**
   * Tap [tap] on [match] is done: [favorite] is the button as the song's star reads now, or
   * null to leave the button as it is.
   */
  readonly favoriteDone: (
    tap: number,
    match: string,
    favorite: RecognizeTileFavorite | null,
  ) => void;
}

export interface RecognizeTileFavoriteDeps<L extends RecognizeTrack, S extends YtSong> {
  /** The kept match's song as the Library and YT Music have it now. */
  readonly result: (match: RecognizeMatch<S>) => Promise<RecognizeResult<L, S>>;
  /** Stars ([on]) or unstars the result's song, silently. */
  readonly star: (result: RecognizeResult<L, S>, on: boolean) => Promise<void>;
  /** Plays the result's song as the card's Play does. */
  readonly play: (result: RecognizeResult<L, S>) => Promise<void>;
  /** The button for the result, as its star reads now. */
  readonly favorite: (result: RecognizeResult<L, S>) => Promise<RecognizeTileFavorite | null>;
  readonly log: (level: "warn" | "info", line: string) => void;
}

/**
 * Follows the star and Play buttons of the tile's match notification: a star tap stars or
 * unstars the kept match's song without opening Wave, then the button shows the star as it reads
 * afterwards, so a write that failed shows the star as it was. A Play tap plays the song and
 * leaves the buttons as they are. Taps are taken one after another. Returns the unsubscribe.
 */
export const followRecognizeTileFavorites = <L extends RecognizeTrack, S extends YtSong>(
  native: RecognizeTileFavoriteNative,
  deps: RecognizeTileFavoriteDeps<L, S>,
): (() => void) => {
  let turn = Promise.resolve();

  const answer = async (kept: string, on: boolean): Promise<RecognizeTileFavorite | null> => {
    const match = readRecognizeMatch<S>(kept);
    if (match === null) return null;
    const result = await deps.result(match);
    await deps.star(result, on).catch(() => {
      deps.log("warn", "Recognize tile: favorite write failed");
    });
    return deps.favorite(result);
  };

  const play = async (kept: string): Promise<null> => {
    const match = readRecognizeMatch<S>(kept);
    if (match === null) return null;
    await deps.play(await deps.result(match)).catch(() => {
      deps.log("warn", "Recognize tile: play failed");
    });
    return null;
  };

  const receive = (): void => {
    for (let request = native.take(); request !== null; request = native.take()) {
      const { tap, match, on, play: playing = false } = request;
      turn = turn
        .then(() => (playing ? play(match) : answer(match, on)))
        .catch(() => null)
        .then((favorite) => native.favoriteDone(tap, match, favorite));
    }
  };

  const stop = native.onRequested(receive);
  receive();
  return stop;
};
