/**
 * Genre classification on the desktop (spec #2100, ticket #2104): the shared classifier and
 * background pass (`@wave/client/genreClassifier`) over this computer's Library, asking Deezer,
 * Wikidata and Apple (iTunes Search API, under 18 requests a minute, for the track's genre and, as a hint,
 * the artist's), each in its own queue (`startDeviceGenres`). A counted stream's own recording is
 * classified at once; a scan, a download or Fix Song (each a change to the song list) wakes the
 * pass, which fills the Library while the app is idle. Only confirmed genres reach the places Wave
 * reads a genre; no music file is written.
 */
import type { LibraryDatabase } from "@wave/client/db/database";
import { startDeviceGenres, type GenrePass } from "@wave/client/genreClassifier";

export interface DesktopGenresOptions {
  readonly db: LibraryDatabase;
  /** Settings › Fix songs online: without it nothing is looked up. */
  readonly enabled: () => boolean;
  /** Wave is idle: no scan running and nobody using the window. */
  readonly idle: () => boolean;
  /** A batch of classifications changed songs' genres or hints: the Library's readers read again. */
  readonly edited?: () => void;
  readonly fetch?: typeof globalThis.fetch;
  readonly log?: (line: string) => void;
}

const describe = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** Starts the background pass; it waits for a wake or for idle before asking anything. */
export const startDesktopGenres = (options: DesktopGenresOptions): GenrePass => {
  const log = options.log ?? (() => {});
  return startDeviceGenres({
    db: options.db,
    enabled: options.enabled,
    idle: options.idle,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.edited === undefined ? {} : { edited: () => options.edited?.() }),
    failed: (source, cause) =>
      log(
        source === null
          ? `genre pass stopped: ${describe(cause)}`
          : `${source} genre lookup failed: ${describe(cause)}`,
      ),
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
