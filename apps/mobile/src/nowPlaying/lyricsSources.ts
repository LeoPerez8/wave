import {
  type FoundLyrics,
  type LyricsAnswer,
  type LyricsSearchSong,
  type LyricsSource,
  type LookupService,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { logLookupFailure, searchLrclibLyrics, ytMusicLyrics } from "@/library/lyricsAndGenre";
import { appRuntime } from "@/library/runtime";

/** A source's request, settled: what it found, or that it failed, logged with the service and why. */
const settle = (
  service: LookupService,
  effect: Effect.Effect<FoundLyrics | null, unknown>,
): Effect.Effect<LyricsAnswer> =>
  effect.pipe(
    Effect.match({
      onSuccess: (lyrics): LyricsAnswer => ({ ok: true, lyrics }),
      onFailure: (cause): LyricsAnswer => {
        logLookupFailure("lyrics search", service, cause);
        return { ok: false };
      },
    }),
  );

const NOTHING: LyricsAnswer = { ok: true, lyrics: null };

/**
 * Asks [source] for [song]'s lyrics, for the Lyrics view's searches (a
 * non-D song's and a Library song's alike). Never fails: a failure is an
 * answer.
 */
export const askLyrics = (source: LyricsSource, song: LyricsSearchSong): Promise<LyricsAnswer> => {
  if (source === "lrclib") {
    return song.lookup === null
      ? Promise.resolve(NOTHING)
      : appRuntime.runPromise(settle("LRCLIB", searchLrclibLyrics(song.lookup)));
  }
  return song.videoId === null
    ? Promise.resolve(NOTHING)
    : appRuntime.runPromise(settle("YT Music", ytMusicLyrics(song.videoId)));
};
