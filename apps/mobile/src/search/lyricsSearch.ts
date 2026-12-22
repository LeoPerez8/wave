import { findLyricMatch } from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo, useState } from "react";

import type { SongRow } from "@wave/client";
import { LibraryStore } from "@/library/LibraryStore";

import { lyricsSearchIndexVersion } from "@/library/lyricsSearchVersion";
import { appRuntime } from "@/library/runtime";
import type { NativeYtSong } from "@/native/waveYtMusic";

import { lyricsQueries } from "./lyricsQueries";

type Ranges = readonly { readonly start: number; readonly end: number }[];

export type LocalLyricsHit =
  | {
      readonly source: "library";
      readonly song: SongRow;
      readonly line: string;
      readonly ranges: Ranges;
      /** When the line is sung; null for lyrics without times (or not re-read yet). */
      readonly timeMs: number | null;
    }
  | {
      readonly source: "stream";
      readonly song: NativeYtSong;
      readonly line: string;
      readonly ranges: Ranges;
      /** When the line is sung; null for lyrics without times (or not re-read yet). */
      readonly timeMs: number | null;
    };

/** One read's matches, before they meet the Library's rows. */
type LyricsAnswer = {
  readonly query: string;
  readonly library: readonly {
    readonly trackId: number;
    readonly line: string;
    readonly ranges: Ranges;
    readonly timeMs: number | null;
  }[];
  readonly stream: readonly Extract<LocalLyricsHit, { source: "stream" }>[];
};

const EMPTY: readonly LocalLyricsHit[] = [];
/** [build]'s value, built on the first call. */
const lazily = <A>(build: () => A): (() => A) => {
  let built: { readonly value: A } | null = null;
  return () => (built ??= { value: build() }).value;
};
const NO_ANSWER: LyricsAnswer = { query: "", library: [], stream: [] };

/** Whether two answers hold the same query and hits; a streamed song is compared by its fields. */
const sameAnswer = (a: LyricsAnswer, b: LyricsAnswer): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

/** Reads the word index for [query] and lets Core choose each hit's line and ranges. */
const readLyrics = (query: string): Promise<LyricsAnswer> =>
  appRuntime.runPromise(
    Effect.gen(function* () {
      const store = yield* LibraryStore;
      const candidates = yield* store.searchLyrics(query);
      const saved = yield* store.searchSavedLyrics(query);
      const streamed = yield* store.streamedSongsByIds(saved.map((candidate) => candidate.videoId));
      const libraryCopies = yield* store.songsWithVideos(
        saved.map((candidate) => candidate.videoId),
      );
      const library: LyricsAnswer["library"][number][] = [];
      for (const candidate of candidates) {
        const match = findLyricMatch(candidate.lyrics, query);
        if (match !== null)
          library.push({
            trackId: candidate.trackId,
            line: match.line,
            ranges: match.ranges,
            timeMs: match.timeMs,
          });
      }
      const stream: LyricsAnswer["stream"][number][] = [];
      for (const candidate of saved) {
        const song = streamed.get(candidate.videoId);
        if (song === undefined || libraryCopies.has(candidate.videoId)) continue;
        const match = findLyricMatch(candidate.lyrics, query);
        if (match !== null)
          stream.push({
            source: "stream",
            song,
            line: match.line,
            ranges: match.ranges,
            timeMs: match.timeMs,
          });
      }
      return { query, library, stream };
    }),
  );

/**
 * Lyrics' results for [query]. The word index is read once typing pauses, or at once on
 * [submit] (#1354): a keystroke reads nothing. Until the new query's answer arrives the last
 * one stays, so the section keeps its place instead of blinking out and back in.
 */
export const useLocalLyricsSearch = (
  query: string,
  songs: readonly SongRow[],
): {
  readonly current: boolean;
  readonly hits: readonly LocalLyricsHit[];
  readonly submit: (query: string) => void;
} => {
  const empty = query.trim() === "";
  const [answer, setShown] = useState<LyricsAnswer>(NO_ANSWER);
  const [queries] = useState(() => {
    let shown = NO_ANSWER;
    // A read again that finds what is shown sets nothing, so Search doesn't render (#2467).
    const setAnswer = (next: LyricsAnswer) => {
      if (sameAnswer(shown, next)) return;
      shown = next;
      setShown(next);
    };
    return lyricsQueries<LyricsAnswer>({
      read: readLyrics,
      answer: (_query, next) => setAnswer(next),
      fail: () => setAnswer(NO_ANSWER),
      clear: () => setAnswer(NO_ANSWER),
    });
  });
  useEffect(() => () => queries.dispose(), [queries]);

  useEffect(() => queries.type(query), [queries, query]);
  // The background fill bumps the index's version every few hundred ms: the settled query is
  // read again, and its last answer stays meanwhile. A bump itself renders nothing, and an
  // empty field doesn't follow it (#1438): during the re-read after an update, Search rendered
  // on every bump though its results rarely changed (#2467).
  useEffect(() => {
    if (empty) return;
    return lyricsSearchIndexVersion.subscribe(queries.refresh);
  }, [queries, empty]);

  // The Library's songs by id, made only once an answer has Library hits to join: the songs
  // change with every scan batch, mostly while nothing is typed.
  const songsById = useMemo(
    () => lazily(() => new Map(songs.map((song) => [song.id, song]))),
    [songs],
  );
  const hits = useMemo((): readonly LocalLyricsHit[] => {
    if (answer.library.length === 0 && answer.stream.length === 0) return EMPTY;
    const found: LocalLyricsHit[] = [];
    for (const hit of answer.library) {
      const song = songsById().get(hit.trackId);
      if (song !== undefined)
        found.push({
          source: "library",
          song,
          line: hit.line,
          ranges: hit.ranges,
          timeMs: hit.timeMs,
        });
    }
    found.push(...answer.stream);
    return found;
  }, [answer, songsById]);

  return {
    current: answer.query === query.trim(),
    hits: empty ? EMPTY : hits,
    submit: queries.submit,
  };
};
