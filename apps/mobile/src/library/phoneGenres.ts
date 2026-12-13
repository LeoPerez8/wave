/**
 * Genre classification on the phone (spec #2100, ticket #2104's shared classifier, #2105): the
 * same classifier, per-host queues and background pass as the desktop, over this phone's Library
 * songs and counted streams, asking Deezer and Apple (iTunes Search API, under 18 requests a
 * minute), each in its own queue. It replaces the streamed-genre lookups; their answers
 * (`streamed_genres`) stay and are still read first for a stream.
 *
 * Every step that reads or writes the database runs on a free turn of the phone's background
 * work ([turn]), never in a tap's path: the pass starts, wakes and moves on only on one, and a
 * source's answer is kept on the turn after it arrives. Only confirmed genres reach a Library
 * song (and so the synced genre); nothing else is synced and no file is written.
 *
 * Free of React Native, so it is tested with fakes at the service seams (fetch, turns, triggers).
 */
import type { LibraryDatabase } from "@wave/client/db/database";
import { genreClassification, recordingOfCopy } from "@wave/client/db/genreClassifications";
import { streamedSongsOf } from "@wave/client/db/streamedSongs";
import {
  appleArtistGenreSource,
  appleGenreSource,
  appleRequestSpacing,
  createGenreClassifier,
  createGenreHostQueues,
  deezerGenreSource,
  startGenrePass,
  type GenreClassifier,
  type GenrePass,
  type GenreSource,
} from "@wave/client/genreClassifier";
import { sql } from "drizzle-orm";

export interface PhoneGenresOptions {
  readonly db: LibraryDatabase;
  /** Settings › Fix songs online is on and Wave is in front. */
  readonly enabled: () => boolean;
  /** The next free turn of the phone's background work. */
  readonly turn: () => Promise<void>;
  readonly fetch?: typeof globalThis.fetch;
  /** The least time between two Apple searches; Apple's limit (18 a minute) by default. */
  readonly appleGapMs?: number;
  /** Library songs whose genre a decision wrote or took off, for what follows the Library. */
  readonly edited?: (trackIds: readonly number[]) => void;
  /** Hears a lookup that failed ([source] named) or a round that stopped. */
  readonly failed?: (source: string | null, cause: unknown) => void;
}

/** [source], keeping its answer for the next free turn. */
const answeringOnTurns = (source: GenreSource, turn: () => Promise<void>): GenreSource => ({
  ...source,
  ask: async (recording, signal, now) => {
    const answer = await source.ask(recording, signal, now);
    await turn();
    return answer;
  },
});

/** The Library songs classified under [recording]. */
const tracksOf = (db: LibraryDatabase, recording: string): number[] =>
  db
    .all<{ copy: string }>(
      sql`SELECT copy FROM genre_copies WHERE recording = ${recording} AND copy LIKE 'track:%'`,
    )
    .map((row) => Number(row.copy.slice(6)));

const shownOf = (db: LibraryDatabase, recording: string | null): string =>
  recording === null ? "null" : JSON.stringify(genreClassification(db, recording)?.shown ?? null);

/**
 * [classifier], each copy started on a free turn; tells [edited] the Library songs whose written
 * genres changed.
 */
const classifyingOnTurns = (
  db: LibraryDatabase,
  classifier: GenreClassifier,
  turn: () => Promise<void>,
  edited: ((trackIds: readonly number[]) => void) | undefined,
): GenreClassifier => ({
  classify: async (copy) => {
    await turn();
    const before = shownOf(db, recordingOfCopy(db, copy.copy));
    const decision = await classifier.classify(copy);
    const recording = recordingOfCopy(db, copy.copy);
    if (recording !== null && shownOf(db, recording) !== before) {
      const tracks = tracksOf(db, recording);
      if (tracks.length > 0) edited?.(tracks);
    }
    return decision;
  },
});

/**
 * Starts the background pass on the next free turn. It classifies once every Library song
 * without a genre and every counted stream, most played first, and resumes from what is stored.
 */
export const startPhoneGenres = async (options: PhoneGenresOptions): Promise<GenrePass> => {
  const { db, turn } = options;
  // Apple's track and artist sources share one spacing, so the phone stays under Apple's rate.
  const apple = {
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    spacing: appleRequestSpacing(
      options.appleGapMs === undefined ? {} : { requestGapMs: options.appleGapMs },
    ),
  };
  const sources = [
    deezerGenreSource(options.fetch),
    appleGenreSource(apple),
    appleArtistGenreSource(apple),
  ].map((source) => answeringOnTurns(source, turn));
  await turn();
  return startGenrePass({
    db,
    classifier: classifyingOnTurns(
      db,
      createGenreClassifier({
        db,
        sources,
        queues: createGenreHostQueues(),
        failed: (source, cause) => options.failed?.(source, cause),
      }),
      turn,
      options.edited,
    ),
    sources: sources.map((source) => source.source),
    streamedSongs: (videoIds) => streamedSongsOf(db, videoIds),
    enabled: options.enabled,
    // Free turns are the phone's idle: every step waits for one.
    idle: () => true,
    sleep: (ms) =>
      ms <= 0 ? turn() : new Promise<void>((resolve) => setTimeout(resolve, ms)).then(turn),
    failed: (cause) => options.failed?.(null, cause),
  });
};

/** What wakes the phone's pass. */
export interface PhoneGenreTriggers {
  /** The play history changed: a counted stream may need a classification. */
  readonly plays: (listener: () => void) => () => void;
  /** A scan, a download or Fix Song saved songs, or Wave came back to the front. */
  readonly library: (listener: () => void) => () => void;
}

/** Wakes [pass], on a free turn, on each trigger. Gives the way to stop listening. */
export const wakePhoneGenres = (
  pass: Pick<GenrePass, "wake">,
  triggers: PhoneGenreTriggers,
  turn: () => Promise<void>,
): (() => void) => {
  let stopped = false;
  const wake = (played?: boolean) => () => {
    void turn().then(() => {
      if (!stopped) pass.wake(played);
    });
  };
  const stopPlays = triggers.plays(wake(true));
  const stopLibrary = triggers.library(wake());
  return () => {
    stopped = true;
    stopPlays();
    stopLibrary();
  };
};
