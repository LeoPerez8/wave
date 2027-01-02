/**
 * Genre classification on the phone (spec #2100, ticket #2104's shared classifier, #2105): the
 * same sources, per-host queues and background pass as the desktop (`startDeviceGenres`), over
 * this phone's Library songs and counted streams. It replaces the streamed-genre lookups; their
 * older answers (`streamed_genres`) stay, read when no confirmed classification has the stream.
 *
 * Every step that reads or writes the database runs on a free turn of the phone's background
 * work ([turn]), never in a tap's path: the pass starts, wakes and moves on only on one, and a
 * source's answer is kept on the turn after it arrives, outside its request's timer. Only
 * confirmed genres reach a Library song without a tag (and so the synced genre); the genre stored
 * beside a song's own stays on the phone, nothing else is synced and no file is written.
 *
 * Free of React Native, so it is tested with fakes at the service seams (fetch, turns, triggers).
 */
import type { LibraryDatabase } from "@wave/client/db/database";
import { startDeviceGenres, type GenrePass, type GenresEdited } from "@wave/client/genreClassifier";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

export interface PhoneGenresOptions {
  readonly db: LibraryDatabase;
  /** Settings › Fix songs online is on and Wave is in front. */
  readonly enabled: () => boolean;
  /**
   * No scan is running. While one is, the backlog waits and nothing of it is read; only the stream
   * of a counted play is classified. Radios and Fix Songs classify apart, and never wait for it.
   */
  readonly idle: () => boolean;
  /** The next free turn of the phone's background work. */
  readonly turn: () => Promise<void>;
  readonly fetch?: typeof globalThis.fetch;
  /** The least time between two Apple searches; Apple's limit (18 a minute) by default. */
  readonly appleGapMs?: number;
  /** Library songs and streams whose genres or hints a batch changed, for what follows the Library. */
  readonly edited?: (edited: GenresEdited) => void;
  /** Hears a lookup that failed ([source] named) or a round that stopped (null). */
  readonly failed?: (source: string | null, cause: unknown) => void;
}

/**
 * Starts the background pass on the next free turn. It classifies once every Library song
 * without a genre and every counted stream, most played first, and resumes from what is stored.
 */
export const startPhoneGenres = async (options: PhoneGenresOptions): Promise<GenrePass> => {
  const { turn } = options;
  await turn();
  return startDeviceGenres({
    db: options.db,
    enabled: options.enabled,
    // Free turns are the phone's idle, which every step waits for, except during a scan.
    idle: options.idle,
    // A scan also stops a song midway, at its next step.
    paused: () => !options.idle(),
    turn,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.appleGapMs === undefined
      ? {}
      : { gapMs: { "itunes.apple.com": options.appleGapMs } }),
    sleep: (ms) =>
      ms <= 0 ? turn() : new Promise<void>((resolve) => setTimeout(resolve, ms)).then(turn),
    ...(options.edited === undefined ? {} : { edited: options.edited }),
    ...(options.failed === undefined ? {} : { failed: options.failed }),
  });
};

/** What wakes the phone's pass. */
export interface PhoneGenreTriggers {
  /** The play history changed: a counted stream may need a classification. */
  readonly plays: (listener: () => void) => () => void;
  /** A scan ended, a download or Fix Song saved songs, or Wave came back to the front. */
  readonly library: (listener: () => void) => () => void;
}

/**
 * Wakes [pass], on a free turn, on each trigger. While not [idle] the library ones are left out: a
 * scan's every save is one, and its end wakes the pass for all of them. Gives the way to stop.
 */
export const wakePhoneGenres = (
  pass: Pick<GenrePass, "wake">,
  triggers: PhoneGenreTriggers,
  turn: () => Promise<void>,
  idle: () => boolean,
): (() => void) => {
  let stopped = false;
  const wake = (played?: boolean) => () => {
    void turn().then(() => {
      if (!stopped) pass.wake(played);
    });
  };
  const stopPlays = triggers.plays(wake(true));
  const wakeLibrary = wake();
  const stopLibrary = triggers.library(() => {
    if (idle()) wakeLibrary();
  });
  return () => {
    stopped = true;
    stopPlays();
    stopLibrary();
  };
};

/** How the app starts the phone's genre classification. */
type PhoneGenresStart = Omit<PhoneGenresOptions, "db"> & {
  readonly triggers: PhoneGenreTriggers;
};

/** Genre classification on this phone, as an app service. */
export class PhoneGenres extends Context.Service<
  PhoneGenres,
  {
    /**
     * Starts the background pass and the triggers that wake it; gives the way to stop both (the
     * pass after its lookup under way).
     */
    readonly start: (options: PhoneGenresStart) => Effect.Effect<() => void>;
  }
>()("@wave/mobile/library/PhoneGenres") {}

/** The service over [startPass], which starts the pass on the Library's database. */
export const phoneGenres = (
  startPass: (options: Omit<PhoneGenresOptions, "db">) => Effect.Effect<GenrePass>,
): PhoneGenres["Service"] => ({
  start: ({ triggers, ...options }) =>
    Effect.map(startPass(options), (pass) => {
      const stopWakes = wakePhoneGenres(pass, triggers, options.turn, options.idle);
      return () => {
        stopWakes();
        void pass.stop();
      };
    }),
});
