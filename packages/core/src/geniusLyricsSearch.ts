/** Genius's role in Search's Lyrics section (ticket #1097). */

import { videoTitle } from "./ytSearch.ts";
import { recordingMatchTitle } from "./ytMusic.ts";
import type { GeniusLyricsHit } from "./genius.ts";
import { isSameSong, type SongLookup } from "./lyricsAndGenre.ts";
import { isLyricPhraseQuery, queryNamesTitle, queryNearlyNamesTitle } from "./titleArtistQuery.ts";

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
  hits.filter((hit) => {
    const song = { title: hit.title, artists: [hit.artist, hit.credit] };
    return !queryNamesTitle(query, song) && !queryNearlyNamesTitle(query, song);
  });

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
