/**
 * Genre classification on the desktop (spec #2100, ticket #2104): the shared classifier and
 * background pass (`@wave/client/genreClassifier`) over this computer's Library, asking Deezer
 * and Apple (iTunes Search API, under 18 requests a minute, for the track's genre and, as a hint,
 * the artist's), each in its own queue. A counted stream is classified at once; a scan, a download or Fix Song (each
 * a change to the song list) wakes the pass, which fills the Library while the app is idle. Only
 * confirmed genres reach the places Wave reads a genre; no music file is written.
 */
import type { LibraryDatabase } from "@wave/client/db/database";
import { streamedSongsOf } from "@wave/client/db/streamedSongs";
import {
  appleArtistGenreSource,
  appleGenreSource,
  appleRequestSpacing,
  createGenreClassifier,
  createGenreHostQueues,
  deezerGenreSource,
  startGenrePass,
  type GenrePass,
} from "@wave/client/genreClassifier";

export interface DesktopGenresOptions {
  readonly db: LibraryDatabase;
  /** Settings › Fix songs online: without it nothing is looked up. */
  readonly enabled: () => boolean;
  /** Wave is idle: no scan running and nobody using the window. */
  readonly idle: () => boolean;
  readonly fetch?: typeof globalThis.fetch;
  readonly log?: (line: string) => void;
}

const describe = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** Starts the background pass; it waits for a wake or for idle before asking anything. */
export const startDesktopGenres = (options: DesktopGenresOptions): GenrePass => {
  const { db } = options;
  // Apple's two sources share one spacing, so the device stays under Apple's rate.
  const apple = {
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    spacing: appleRequestSpacing(),
  };
  const sources = [
    deezerGenreSource(options.fetch),
    appleGenreSource(apple),
    appleArtistGenreSource(apple),
  ];
  const log = options.log ?? (() => {});
  return startGenrePass({
    db,
    classifier: createGenreClassifier({
      db,
      sources,
      queues: createGenreHostQueues(),
      failed: (source, cause) => log(`${source} genre lookup failed: ${describe(cause)}`),
    }),
    sources: sources.map((source) => source.source),
    streamedSongs: (videoIds) => streamedSongsOf(db, videoIds),
    enabled: options.enabled,
    idle: options.idle,
    failed: (cause) => log(`genre pass stopped: ${describe(cause)}`),
  });
};

/** What wakes the pass: a play that ended, and a change to the song list. */
export interface GenreTriggers {
  readonly playback: {
    readonly subscribe: (listener: (change: "played" | "starred") => void) => () => void;
  };
  readonly library: { readonly subscribe: (listener: () => void) => () => void };
}

/**
 * Wakes [pass] on a counted stream's end (classified at once) and on a scan, a download or Fix
 * Song (classified once idle). Gives the way to stop listening.
 */
export const wakeGenrePass = (pass: Pick<GenrePass, "wake">, triggers: GenreTriggers) => {
  const stopPlays = triggers.playback.subscribe((change) => {
    if (change === "played") pass.wake(true);
  });
  const stopLibrary = triggers.library.subscribe(() => pass.wake());
  pass.wake();
  return () => {
    stopPlays();
    stopLibrary();
  };
};
