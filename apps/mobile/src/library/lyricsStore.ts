import type { SavedLyrics } from "@wave/core";
import * as Effect from "effect/Effect";
import {
  forgetSavedLyrics,
  indexSavedLyrics,
  keepSavedLyrics,
  selectSavedLyrics,
  selectSavedLyricsCandidates,
  selectSavedLyricsSearchIndexPage,
  type SavedLyricsCandidate,
} from "@wave/client/db/savedLyrics";
import { notifyLyricsSearchIndexChanged } from "./lyricsSearchVersion";
import {
  keepLyricsMiss,
  selectLyricsSearchTrack,
  type LyricsSearchTrack,
} from "@wave/client/db/lyricsMisses";
import {
  keepLyricsSearchText,
  selectLyricsCandidates,
  selectLyricsIndexPage,
  selectLyricsIndexTarget,
  selectStaleLyricsIndexPage,
  selectLyricsTrackIdAtPath,
  type LyricsCandidate,
  type LyricsIndexTarget,
} from "@wave/client/db/lyricsSearchIndex";
import type { LibraryStoreAccess, LibraryStoreError } from "./libraryStoreAccess.ts";

/** The Library store's lyrics: those saved for streams, searches that found nothing, and Search's lyrics index. */
export interface LyricsStore {
  /**
   * What the Lyrics view saved for a non-D song's video (Core's
   * `SavedLyrics`): lyrics it found online, or a miss; null for nothing.
   */
  readonly savedLyrics: (videoId: string) => Effect.Effect<SavedLyrics | null, LibraryStoreError>;
  /** Saves [saved] for [videoId], replacing what was saved before. This phone only. */
  readonly keepSavedLyrics: (
    videoId: string,
    saved: SavedLyrics,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Drops what was saved for [videoIds] (their lyrics are in a file now). */
  readonly forgetSavedLyrics: (
    videoIds: readonly string[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /**
   * What the Lyrics view's online search for the Library track [trackId]
   * goes by, and when it last found nothing; null for no such track.
   */
  readonly lyricsSearchTrack: (
    trackId: number,
  ) => Effect.Effect<LyricsSearchTrack | null, LibraryStoreError>;
  /** Remembers that the search for [trackId] found nothing at [checkedAt]; null forgets it. This phone only. */
  readonly keepLyricsMiss: (
    trackId: number,
    checkedAt: number | null,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** A page of existing Library files whose lyrics have not been indexed yet. */
  readonly lyricsIndexPage: (
    afterId: number,
    limit: number,
  ) => Effect.Effect<readonly LyricsIndexTarget[], LibraryStoreError>;
  /** Current file and has-lyrics flag for a track changed by a scan or tag write. */
  readonly lyricsIndexTarget: (
    trackId: number,
  ) => Effect.Effect<LyricsIndexTarget | null, LibraryStoreError>;
  /** A bounded page of indexed rows whose file/lyrics flag became stale. */
  readonly staleLyricsIndexPage: (
    afterId: number,
    limit: number,
  ) => Effect.Effect<readonly LyricsIndexTarget[], LibraryStoreError>;
  /** Track id currently using a file path, if any. */
  readonly lyricsTrackIdAtPath: (path: string) => Effect.Effect<number | null, LibraryStoreError>;
  /**
   * Stores timestamp-free lyrics and their searchable word positions, local to
   * this phone. Empty lyrics mark the file checked; null removes the song.
   */
  readonly keepLyricsSearchText: (
    trackId: number,
    lyrics: string | null,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Indexed phrase candidates; Core finds their matching line and highlight ranges. */
  readonly searchLyrics: (
    query: string,
  ) => Effect.Effect<readonly LyricsCandidate[], LibraryStoreError>;
  /** Indexed saved streamed-song lyrics that may contain [query]. */
  readonly searchSavedLyrics: (
    query: string,
  ) => Effect.Effect<readonly SavedLyricsCandidate[], LibraryStoreError>;
  /** A bounded page of found saved lyrics still to backfill into Search. */
  readonly savedLyricsSearchIndexPage: (
    afterVideoId: string,
    limit: number,
  ) => Effect.Effect<readonly SavedLyricsCandidate[], LibraryStoreError>;
  /** Adds a pre-migration saved lyric to Search's word index. */
  readonly indexSavedLyricsSearchText: (
    candidate: SavedLyricsCandidate,
  ) => Effect.Effect<void, LibraryStoreError>;
}

/** The lyrics' part of the Library store, over its shared reads and writes. */
export const lyricsStore = ({ db, attempt, writeAttempt }: LibraryStoreAccess): LyricsStore => {
  return {
    savedLyrics: (videoId) => attempt("read saved lyrics", (db) => selectSavedLyrics(db, videoId)),

    keepSavedLyrics: (videoId, saved) =>
      writeAttempt("save lyrics", () => {
        keepSavedLyrics(db, videoId, saved, Date.now());
        notifyLyricsSearchIndexChanged();
      }),

    forgetSavedLyrics: (videoIds) =>
      writeAttempt("forget saved lyrics", () => {
        forgetSavedLyrics(db, videoIds);
        notifyLyricsSearchIndexChanged();
      }),

    lyricsSearchTrack: (trackId) =>
      attempt("read the song's lyrics search", (db) => selectLyricsSearchTrack(db, trackId)),

    keepLyricsMiss: (trackId, checkedAt) =>
      writeAttempt("remember the lyrics search", () => keepLyricsMiss(db, trackId, checkedAt)),

    lyricsIndexPage: (afterId, limit) =>
      attempt("read a page of lyrics to index", (db) => selectLyricsIndexPage(db, afterId, limit)),

    lyricsIndexTarget: (trackId) =>
      attempt("read lyrics index target", (db) => selectLyricsIndexTarget(db, trackId)),

    staleLyricsIndexPage: (afterId, limit) =>
      attempt("read stale lyrics index rows", (db) =>
        selectStaleLyricsIndexPage(db, afterId, limit),
      ),

    lyricsTrackIdAtPath: (path) =>
      attempt("find lyrics index track", (db) => selectLyricsTrackIdAtPath(db, path)),

    keepLyricsSearchText: (trackId, lyrics) =>
      writeAttempt("index lyrics for Search", () => keepLyricsSearchText(db, trackId, lyrics)),

    searchLyrics: (query) =>
      attempt("search indexed lyrics", (db) => selectLyricsCandidates(db, query)),

    searchSavedLyrics: (query) =>
      attempt("search saved lyrics", (db) => selectSavedLyricsCandidates(db, query)),

    savedLyricsSearchIndexPage: (afterVideoId, limit) =>
      attempt("read saved lyrics to index", (db) =>
        selectSavedLyricsSearchIndexPage(db, afterVideoId, limit),
      ),

    indexSavedLyricsSearchText: (candidate) =>
      writeAttempt("index saved lyrics for Search", () => indexSavedLyrics(db, candidate)),
  };
};
