/** Genius's role in Search's Lyrics section (ticket #1097). */

import { videoTitle } from "./ytSearch.ts";
import { recordingMatchTitle } from "./ytMusic.ts";
import type { GeniusLyricsHit } from "./genius.ts";
import { isSameSong, type SongLookup } from "./lyricsAndGenre.ts";
import { isLyricPhraseQuery, queryNamesTitleOrNearly } from "./titleArtistQuery.ts";

export const GENIUS_LYRICS_SEARCH_DELAY_MS = 300;
export const GENIUS_LYRICS_SEARCH_LIMIT = 20;
export const GENIUS_LYRICS_SEARCH_PREVIEW = 5;

export interface GeniusLyricsSearchRequest {
  readonly query: string;
  readonly delayMs: number;
}

/**
 * A lyric phrase (`isLyricPhraseQuery`) waits for a typing pause. Fewer than three words, a query
 * that names a song Search shows ([namesSong], #1470), or the switch being off asks nothing.
 */
export const geniusLyricsSearchRequest = (
  query: string,
  enabled: boolean,
  namesSong = false,
): GeniusLyricsSearchRequest | null => {
  const trimmed = query.trim();
  if (!enabled || !isLyricPhraseQuery(trimmed, namesSong)) return null;
  return { query: trimmed, delayMs: GENIUS_LYRICS_SEARCH_DELAY_MS };
};

/**
 * [hits] without those whose title is what was typed, exactly or a letter off (#2882): Genius
 * searches titles too, and such a hit matched its title, not its lyrics.
 */
export const foundByLyrics = (query: string, hits: readonly GeniusLyricsHit[]): GeniusLyricsHit[] =>
  hits.filter(
    (hit) =>
      !queryNamesTitleOrNearly(query, { title: hit.title, artists: [hit.artist, hit.credit] }),
  );

/** Omit recordings already represented by a song or lyric result. */
export const uniqueGeniusLyricsHits = (
  hits: readonly GeniusLyricsHit[],
  shown: readonly SongLookup[],
): GeniusLyricsHit[] => {
  const shownByTitle = new Map<string, SongLookup[]>();
  for (const song of shown) {
    const title = recordingMatchTitle(videoTitle(song.title));
    const matches = shownByTitle.get(title) ?? [];
    matches.push(song);
    shownByTitle.set(title, matches);
  }
  return hits
    .filter(
      (hit) =>
        !shownByTitle
          .get(recordingMatchTitle(videoTitle(hit.title)))
          ?.some(
            (song) =>
              isSameSong(song, hit.title, hit.artist) || isSameSong(song, hit.title, hit.credit),
          ),
    )
    .slice(0, GENIUS_LYRICS_SEARCH_LIMIT);
};

/** What looking a hit's song up on YT Music said: it plays, isn't there, or couldn't be asked. */
export type GeniusHitFound = "playable" | "missing" | "failed";

/** Which of Genius's hits Search shows. */
export interface PlayableGeniusHits {
  /** The hits that play, in Genius's order, up to the first still being looked up, so an answer only adds rows at the end. */
  readonly hits: readonly GeniusLyricsHit[];
  /** The hits to look up now. */
  readonly wanted: readonly GeniusLyricsHit[];
  /** Hits past the ones looked at so far wait for Show all. */
  readonly more: boolean;
  /** None plays and some couldn't be looked up. */
  readonly failed: boolean;
}

/**
 * Splits [candidates] by what is known of them (#2882). Unless [all] are wanted, it goes down the
 * list for a preview's worth, each missing song giving its place to the next. A song [inLibrary]
 * needs no lookup, and when YT Music can't be asked ([mayAsk]) nothing else plays.
 */
export const playableGeniusHits = (
  candidates: readonly GeniusLyricsHit[],
  options: {
    readonly found: (hit: GeniusLyricsHit) => GeniusHitFound | undefined;
    readonly all: boolean;
    readonly inLibrary: (hit: GeniusLyricsHit) => boolean;
    readonly mayAsk: boolean;
  },
): PlayableGeniusHits => {
  const hits: GeniusLyricsHit[] = [];
  const wanted: GeniusLyricsHit[] = [];
  const places = options.all ? candidates.length : GENIUS_LYRICS_SEARCH_PREVIEW;
  let taken = 0;
  let looked = 0;
  let failed = false;
  for (const hit of candidates) {
    if (taken === places) break;
    looked += 1;
    const state = options.inLibrary(hit)
      ? "playable"
      : options.mayAsk
        ? options.found(hit)
        : "missing";
    if (state === "missing") continue;
    taken += 1;
    if (state === undefined) wanted.push(hit);
    else if (state === "failed") failed = true;
    else if (wanted.length === 0) hits.push(hit);
  }
  return {
    hits,
    wanted,
    more: looked < candidates.length,
    failed: failed && hits.length === 0 && wanted.length === 0,
  };
};

/** A query's online outcome, kept distinct so the Search section can render each state. */
export type GeniusLyricsSearchState =
  | { readonly query: string; readonly status: "idle" | "disabled" }
  | { readonly query: string; readonly status: "loading" }
  | { readonly query: string; readonly status: "hits"; readonly hits: readonly GeniusLyricsHit[] }
  | { readonly query: string; readonly status: "signedOut" | "failed" | "offline" };

/** A result only settles the matching request; a late reply cannot replace a newer query. */
export const settleGeniusLyricsSearch = (
  current: GeniusLyricsSearchState,
  query: string,
  outcome:
    | { readonly status: "hits"; readonly hits: readonly GeniusLyricsHit[] }
    | { readonly status: "signedOut" | "failed" | "offline" },
): GeniusLyricsSearchState =>
  current.query !== query || current.status !== "loading" ? current : { query, ...outcome };
