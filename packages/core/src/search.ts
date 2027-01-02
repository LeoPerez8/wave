/**
 * Search: finds songs, albums, artists, genres and playlists as you type.
 *
 * - Case, accents and punctuation are ignored; every word of the query has to
 *   start a word of the entry (`beyo` finds `Beyoncé`), in any order. With
 *   three or more query words, one word may be one letter off a word. A name
 *   split by punctuation is also found spelled as one word (`acdc`, `aha`).
 * - Songs are also found by their artist and album, albums by their artist.
 * - Best match first: the exact name, then names that start with the query,
 *   then names with the query's words elsewhere, then entries found by their
 *   artist or album. Equally good matches: artists, albums, songs, playlists,
 *   genres in that order (names that are the query: songs, albums, artists,
 *   #1813), then the shorter name, then A–Z.
 */

import { compareStrings, foldAccentsAndCase } from "./library.ts";
import { parseLyrics } from "./lyrics.ts";
import { tableFolder } from "./nameFolding.ts";

export type SearchKind = "artist" | "album" | "song" | "playlist" | "genre";

/** Something search can find. */
export interface SearchEntry {
  readonly kind: SearchKind;
  /** What the entry is called: a song's title, an album's title, an artist's name… */
  readonly name: string;
  /** What else finds it, ranked below its name: a song's artist and album, an album's artist. */
  readonly also?: readonly string[] | undefined;
}

export interface SearchGroup<E extends SearchEntry> {
  readonly kind: SearchKind;
  /** The best matches, at most `limit` of them. */
  readonly items: readonly E[];
  /** How many entries of this type match. */
  readonly total: number;
}

export interface SearchResults<E extends SearchEntry> {
  /** The best match of any type, or null when nothing matches. */
  readonly top: E | null;
  /** One group per type with matches, best match first; the groups ordered by their best match. */
  readonly groups: readonly SearchGroup<E>[];
}

export interface SearchOptions<E extends SearchEntry = SearchEntry> {
  /** The most matches to return per type (all of them by default). */
  readonly limit?: number | undefined;
  /**
   * Entries this search leaves out, as if the index didn't have them: they're
   * neither results nor counted, and don't make the top result or order the
   * groups.
   */
  readonly skip?: ((entry: E) => boolean) | undefined;
}

export interface SearchIndex<E extends SearchEntry> {
  readonly search: (query: string, options?: SearchOptions<E>) => SearchResults<E>;
  /** Drop an unfinished iterator to cancel. Only complete queries populate the prefix cache. */
  readonly searchSteps: (
    query: string,
    options?: SearchOptions<E>,
  ) => Generator<void, SearchResults<E>>;
}

const APOSTROPHES = /['’ʼ`´]/g;
const SEPARATORS = /[^\p{L}\p{N}]+/gu;
const LEADING_ARTICLE = /^(?:the|a|an) (?=\S)/;

/**
 * Search text: case and accents folded, apostrophes dropped (`Don't` → `dont`)
 * and any other punctuation turned into a word break (`AC/DC` → `ac dc`).
 */
export const normalizeSearchText = tableFolder((text) =>
  foldAccentsAndCase(text.replace(APOSTROPHES, "")).replace(SEPARATORS, " ").trim(),
);

export interface LyricSearchMatch {
  readonly line: string;
  /** UTF-16 ranges in `line`, suitable for rendering highlighted text. */
  readonly ranges: readonly { readonly start: number; readonly end: number }[];
  /** The line's place among the lyrics' lines. */
  readonly lineIndex: number;
  /** When the line is sung, from synced lyrics; null when the lyrics carry no times. */
  readonly timeMs: number | null;
}

/** How long before a found line playback starts, so the line is heard from its first word. */
export const LYRIC_JUMP_LEAD_MS = 2000;

/** Where playing from a found line at [timeMs] starts: 2 s before it, never before 0:00. */
export const lyricJumpStart = (timeMs: number): number => Math.max(0, timeMs - LYRIC_JUMP_LEAD_MS);

/**
 * The time a lyric result shows beside its found line: the line's [timeMs] when the song can
 * play here, null otherwise (no time on the line, or a Library song without a file, whose row
 * tap downloads it; the time shows once it can play).
 */
export const lyricResultTime = ({
  timeMs,
  playable,
}: {
  readonly timeMs: number | null;
  readonly playable: boolean;
}): number | null => (playable ? timeMs : null);

/** What tapping a lyric result's time does (`lyricLineTap`). */
export type LyricLineTap =
  /** The song is already the current one: it only seeks, the queue stays; [play] when paused. */
  | { readonly kind: "seek"; readonly positionMs: number; readonly play: boolean }
  /** It plays as a tap on its row plays it (`searchSongTap`), loaded at [startPositionMs]. */
  | { readonly kind: "play"; readonly startPositionMs: number };

/**
 * Tapping the time of a line sung at [timeMs]: the song plays from 2 s before the line
 * (`lyricJumpStart`). When it is the [current] song it only seeks there, and a paused one
 * plays, since the button promises the line is heard.
 */
export const lyricLineTap = (
  timeMs: number,
  { current, playing }: { readonly current: boolean; readonly playing: boolean },
): LyricLineTap => {
  const start = lyricJumpStart(timeMs);
  return current
    ? { kind: "seek", positionMs: start, play: !playing }
    : { kind: "play", startPositionMs: start };
};

/**
 * Where a found line's snippet starts so its matched words fit in [budget] characters, a leading
 * "… " counted: 0 when the match already ends inside the budget, else the earliest word start
 * that leaves room for the match, so as much lead-in as fits stays. Never past the match.
 */
export const lyricSnippetStart = (
  line: string,
  ranges: LyricSearchMatch["ranges"],
  budget: number,
): number => {
  const first = ranges[0];
  const last = ranges.at(-1);
  if (first === undefined || last === undefined || last.end <= budget) return 0;
  const earliest = last.end - budget + 2;
  for (let index = Math.max(1, earliest); index < first.start; index++)
    if (/\s/.test(line[index - 1] ?? "") && !/\s/.test(line[index] ?? "")) return index;
  return first.start;
};

/**
 * A lyric line's words as the lyrics index splits them (`normalizeSearchText`),
 * each with its range in the line. Combining marks stay inside a word, so text
 * written with decomposed accents (`n`, `a`, U+0303, `o` for `não`) reads as one word.
 */
const lyricWords = (line: string): { word: string; start: number; end: number }[] =>
  [...line.matchAll(LYRIC_TOKEN)].flatMap((match) =>
    normalizeSearchText(match[0])
      .split(" ")
      .filter(Boolean)
      .map((word) => ({ word, start: match.index, end: match.index + match[0].length })),
  );

const LYRIC_TOKEN = /[\p{L}\p{N}\p{M}]+(?:['’ʼ`´][\p{L}\p{N}\p{M}]+)*/gu;

/** Finds the first lyric line containing the query's words in order and next to one another. */
export const findLyricMatch = (lyricsText: string, query: string): LyricSearchMatch | null => {
  const words = normalizeSearchText(query).split(" ").filter(Boolean);
  if (words.length === 0) return null;
  const lyrics = parseLyrics(lyricsText);
  const lines: readonly { readonly text: string; readonly timeMs: number | null }[] =
    lyrics.kind === "synced"
      ? lyrics.lines
      : lyrics.kind === "unsynced"
        ? lyrics.lines.map((text) => ({ text, timeMs: null }))
        : [];
  for (const [lineIndex, { text: line, timeMs }] of lines.entries()) {
    const tokens = lyricWords(line);
    for (let start = 0; start <= tokens.length - words.length; start++) {
      if (words.every((word, offset) => tokens[start + offset]?.word === word)) {
        const ranges: { start: number; end: number }[] = [];
        for (const token of tokens.slice(start, start + words.length)) {
          // Words folded out of one character share its range; highlight it once.
          if (ranges.at(-1)?.start !== token.start)
            ranges.push({ start: token.start, end: token.end });
        }
        return { line, ranges, lineIndex, timeMs };
      }
    }
  }
  return null;
};

/** How well an entry matches, best first. */
const Tier = {
  /** The name is the query (ignoring a leading article, or spaced differently). */
  exact: 0,
  /** The name starts with the query's words. */
  startsWithWords: 1,
  /** The name starts with the query, the last word unfinished. */
  startsWith: 2,
  /** Every word of the query starts a word of the name. */
  nameWords: 3,
  /** Every word of the query starts a word of the name, artist or album. */
  anyWords: 4,
  /** Every query word matches the name, one of them one letter off. */
  nearNameWords: 5,
  /** Every query word matches the name, artist or album, one of them one letter off. */
  nearAnyWords: 6,
} as const;

/** How many query words allow one wrong letter inside a matching word. */
export const TYPO_MIN_WORDS = 3;

type Tier = (typeof Tier)[keyof typeof Tier];

/** An entry prepared for matching. */
export interface Indexed<E> {
  readonly entry: E;
  /** Which part of the index it comes from (a catalog's source), for ties. */
  readonly group: number;
  /** Its place in its part, for ties. */
  readonly order: number;
  /** Normalized name. */
  readonly name: string;
  /** Normalized name without a leading article. */
  readonly bare: string;
  /** The name's words joined without spaces. */
  readonly compact: string;
  /** ` ` + the name, so ` ${word}` is found where a name word starts with `word`. */
  readonly nameWords: string;
  /** ` ` + the name, then the `also` texts. */
  readonly allWords: string;
}

type Query = SearchQuery;

const startsWords = (name: string, query: string): boolean =>
  name.startsWith(query) && (name.length === query.length || name.charAt(query.length) === " ");

const hasEveryWord = (words: string, wordStarts: readonly string[]): boolean => {
  for (const start of wordStarts) if (!words.includes(start)) return false;
  return true;
};

/** Whether [a] and [b] differ by at most one letter added, removed or replaced. */
const oneEditAway = (a: string, b: string): boolean => {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (la > lb) i++;
    else if (lb > la) j++;
    else {
      i++;
      j++;
    }
  }
  if (i < la || j < lb) edits++;
  return edits <= 1;
};

/** Whether [word] is a whole title word or a typed prefix of it, one letter off. */
const nearWord = (queryWord: string, word: string): boolean => {
  const queryLength = queryWord.length;
  const wordLength = word.length;
  if (queryLength < 2 || wordLength < 2) return false;
  if (wordLength > queryLength && oneEditAway(queryWord, word.slice(0, queryLength))) return true;
  return Math.abs(wordLength - queryLength) <= 1 && oneEditAway(queryWord, word);
};

/** Whether [words] (a leading-space string of normalized words) holds one near [queryWord]. */
const hasNearWord = (words: string, queryWord: string): boolean => {
  let start = 1;
  while (start < words.length) {
    const space = words.indexOf(" ", start);
    const end = space === -1 ? words.length : space;
    if (end > start && nearWord(queryWord, words.slice(start, end))) return true;
    if (space === -1) break;
    start = space + 1;
  }
  return false;
};

/**
 * A near match for a query of three or more words: every query word starts a
 * word of the entry except one, which is one letter off a word.
 */
const nearTier = <E>(item: Indexed<E>, query: Query): Tier | null => {
  if (query.words.length < TYPO_MIN_WORDS) return null;
  let missing = "";
  for (let index = 0; index < query.words.length; index++) {
    if (item.allWords.includes(query.wordStarts[index]!)) continue;
    if (missing !== "") return null;
    missing = query.words[index]!;
  }
  if (missing.length < 2) return null;
  if (hasNearWord(item.nameWords, missing)) return Tier.nearNameWords;
  return hasNearWord(item.allWords, missing) ? Tier.nearAnyWords : null;
};

/**
 * The entry's tier for the query, or null when it doesn't match. An entry
 * matches when every query word starts one of its words, or when its name
 * spelled as one word starts with the query spelled as one word. With three
 * or more query words, one query word may instead be one letter off a word.
 *
 * Queries of one or two words only narrow as they grow, so typing reuses the
 * previous matches; longer queries check their candidates again because a
 * near match can appear when another letter is typed.
 */
const tierOf = <E>(item: Indexed<E>, query: Query): Tier | null => {
  const { name, bare, compact } = item;
  const joined = compact.startsWith(query.compact);
  if (!joined && !hasEveryWord(item.allWords, query.wordStarts)) return nearTier(item, query);
  if (name === query.text || bare === query.text || compact === query.compact) return Tier.exact;
  if (startsWords(name, query.text) || startsWords(bare, query.text)) return Tier.startsWithWords;
  if (joined || name.startsWith(query.text) || bare.startsWith(query.text)) return Tier.startsWith;
  if (hasEveryWord(item.nameWords, query.wordStarts)) return Tier.nameWords;
  return Tier.anyWords;
};

/**
 * The tier of an entry no word of whose name starts with the query's one word,
 * while a word of its artist or album does: the query's only way into the name
 * is spelled as one word. Equals `tierOf` for such an entry, with one check.
 */
const tierWithoutNameWord = <E>(item: Indexed<E>, query: Query): Tier =>
  item.compact === query.compact
    ? Tier.exact
    : item.compact.startsWith(query.compact)
      ? Tier.startsWith
      : Tier.anyWords;

interface Hit<E> {
  readonly item: Indexed<E>;
  readonly tier: Tier;
}

/** Which type wins between equally good matches. */
const KIND_ORDER: Readonly<Record<SearchKind, number>> = {
  artist: 0,
  album: 1,
  song: 2,
  playlist: 3,
  genre: 4,
};

/**
 * Which type wins between names that are the query: a song's title before an album's and an
 * artist's name ("love is blind" is the song before the artist, #1813).
 */
const EXACT_KIND_ORDER: Readonly<Record<SearchKind, number>> = {
  song: 0,
  album: 1,
  artist: 2,
  playlist: 3,
  genre: 4,
};

/** Orders a match of [item] at [tier] against [other], best first. */
const compareHit = <E extends SearchEntry>(tier: Tier, item: Indexed<E>, other: Hit<E>): number =>
  tier - other.tier ||
  (tier === Tier.exact ? EXACT_KIND_ORDER : KIND_ORDER)[item.entry.kind] -
    (tier === Tier.exact ? EXACT_KIND_ORDER : KIND_ORDER)[other.item.entry.kind] ||
  item.name.length - other.item.name.length ||
  compareStrings(item.name, other.item.name) ||
  item.group - other.item.group ||
  item.order - other.item.order;

const compareHits = <E extends SearchEntry>(a: Hit<E>, b: Hit<E>): number =>
  compareHit(a.tier, a.item, b);

/** Normalizes repeated text (artist and album names) once per index build. */
export const memoize = (normalize: (text: string) => string): ((text: string) => string) => {
  const cache = new Map<string, string>();
  return (text) => {
    let normalized = cache.get(text);
    if (normalized === undefined) {
      normalized = normalize(text);
      cache.set(text, normalized);
    }
    return normalized;
  };
};

/** The best `limit` hits of one type, kept in order, and how many there were. */
interface Ranking<E> {
  readonly hits: Hit<E>[];
  total: number;
}

/** Counts a match of [item] at [tier], keeping it when it is among the best [limit]. */
const addHit = <E extends SearchEntry>(
  ranking: Ranking<E>,
  item: Indexed<E>,
  tier: Tier,
  limit: number,
): void => {
  ranking.total++;
  const { hits } = ranking;
  // Most matches of a broad query rank below the kept ones: turned down before anything is made.
  if (hits.length >= limit && compareHit(tier, item, hits[hits.length - 1]!) >= 0) return;
  let low = 0;
  let high = hits.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (compareHit(tier, item, hits[mid]!) >= 0) low = mid + 1;
    else high = mid;
  }
  hits.splice(low, 0, { item, tier });
  if (hits.length > limit) hits.pop();
};

const NOTHING: SearchResults<never> = { top: null, groups: [] };

/** How many recent queries keep their matches for narrowing. */
const RECENT_QUERIES = 16;

/**
 * Prepares [entry] for matching: its texts normalized once, so each search
 * only compares prepared text. [normalize] is shared across a build, so
 * repeated artist and album names are normalized once.
 */
export const prepareSearchEntry = <E extends SearchEntry>(
  entry: E,
  group: number,
  order: number,
  normalize: (text: string) => string,
): Indexed<E> => {
  const name = normalize(entry.name);
  const nameWords = ` ${name}`;
  let allWords = nameWords;
  for (const text of entry.also ?? []) allWords += ` ${normalize(text)}`;
  return {
    entry,
    group,
    order,
    name,
    bare: name.replace(LEADING_ARTICLE, ""),
    compact: name.replaceAll(" ", ""),
    nameWords,
    allWords,
  };
};

/**
 * Indexes entries for searching. Build the index once per library change;
 * each search then only compares prepared text, and a query typed onwards
 * from the previous one only re-checks the previous matches.
 */
export const createSearchIndex = <E extends SearchEntry>(entries: readonly E[]): SearchIndex<E> => {
  const normalize = memoize(normalizeSearchText);
  return searchIndexOver(
    entries.map((entry, order) => prepareSearchEntry(entry, 0, order, normalize)),
  );
};

/**
 * Whether one entry matches [text], as an index's search would find it, for
 * matching rows one at a time (a database's query); null for a query with
 * nothing to match by. Each call normalizes the entry's text again.
 */
export const searchMatcher = (text: string): ((entry: SearchEntry) => boolean) | null => {
  const normalized = normalizeSearchText(text);
  if (normalized === "") return null;
  const words = normalized.split(" ");
  const query: Query = {
    text: normalized,
    compact: words.join(""),
    words,
    wordStarts: words.map((word) => ` ${word}`),
  };
  return (entry) => tierOf(prepareSearchEntry(entry, 0, 0, normalizeSearchText), query) !== null;
};

/** A search index over entries already prepared (`prepareSearchEntry`). */
export const searchIndexOver = <E extends SearchEntry>(
  indexed: readonly Indexed<E>[],
): SearchIndex<E> => searchIndexOverParts([indexed]);

/** Searches stable source arrays in order without copying them into one Library-sized array. */
export const searchIndexOverParts = <E extends SearchEntry>(
  parts: readonly (readonly Indexed<E>[])[],
): SearchIndex<E> => {
  const lists = parts.map((items) => ({ items }));
  return searchIndexOverCandidates(() => lists);
};

/**
 * Entries a query may match: [items], less those [keep] turns down. A list
 * never holds an entry twice, and the lists of one query share none.
 */
export interface SearchCandidates<E> {
  readonly items: readonly Indexed<E>[];
  readonly keep?: ((item: Indexed<E>) => boolean) | undefined;
  /**
   * The query is one word, and each of [items] has a word of its artist or
   * album starting with it but none of its name: they all match, and the
   * name spelled as one word alone tells how well.
   */
  readonly withoutNameWord?: boolean | undefined;
}

/** A query as matching reads it. */
export interface SearchQuery {
  readonly text: string;
  readonly compact: string;
  /** Each word of the query. */
  readonly words: readonly string[];
  /** Each word of the query with a leading space. */
  readonly wordStarts: readonly string[];
}

/**
 * A search index that checks only the entries [candidatesFor] gives a query:
 * every entry the query matches has to be among them. Each candidate is
 * matched and ranked by the rules above, so the results are those of a search
 * over every entry; only the work follows the candidates.
 */
export const searchIndexOverCandidates = <E extends SearchEntry>(
  candidatesFor: (query: SearchQuery) => readonly SearchCandidates<E>[],
): SearchIndex<E> => {
  // The matches of recent queries, newest last. Typing onwards narrows the
  // latest; deleting back falls back to an earlier, shorter one.
  const recent: {
    readonly text: string;
    readonly matches: readonly Indexed<E>[];
  }[] = [];
  const candidates = (query: SearchQuery): readonly SearchCandidates<E>[] => {
    // A near match can appear as a word grows, so longer queries check fresh candidates.
    if (query.words.length >= TYPO_MIN_WORDS) return candidatesFor(query);
    let best: (typeof recent)[number] | undefined;
    for (const earlier of recent)
      if (
        query.text.startsWith(earlier.text) &&
        (best === undefined || earlier.text.length > best.text.length)
      )
        best = earlier;
    const given = candidatesFor(query);
    if (best === undefined) return given;
    let count = 0;
    for (const list of given) count += list.items.length;
    return best.matches.length <= count ? [{ items: best.matches }] : given;
  };

  function* searchSteps(
    text: string,
    options: SearchOptions<E> = {},
  ): Generator<void, SearchResults<E>> {
    const normalized = normalizeSearchText(text);
    if (normalized === "") return NOTHING;
    const words = normalized.split(" ");
    const query: Query = {
      text: normalized,
      compact: words.join(""),
      words,
      wordStarts: words.map((word) => ` ${word}`),
    };
    const limit = Math.max(1, options.limit ?? Number.POSITIVE_INFINITY);
    const { skip } = options;

    const matches: Indexed<E>[] = [];
    const byKind = new Map<SearchKind, Ranking<E>>();
    const seen = words.length >= TYPO_MIN_WORDS ? new Set<Indexed<E>>() : undefined;
    let remaining = 512;
    for (const { items, keep, withoutNameWord } of candidates(query)) {
      for (const item of items) {
        if (remaining-- === 0) {
          yield;
          remaining = 511;
        }
        if (keep !== undefined && !keep(item)) continue;
        if (seen !== undefined) {
          if (seen.has(item)) continue;
          seen.add(item);
        }
        const tier =
          withoutNameWord === true ? tierWithoutNameWord(item, query) : tierOf(item, query);
        if (tier === null) continue;
        matches.push(item);
        if (skip?.(item.entry) === true) continue;
        let ranking = byKind.get(item.entry.kind);
        if (ranking === undefined) {
          ranking = { hits: [], total: 0 };
          byKind.set(item.entry.kind, ranking);
        }
        addHit(ranking, item, tier, limit);
      }
    }
    const same = recent.findIndex((earlier) => earlier.text === normalized);
    if (same >= 0) recent.splice(same, 1);
    recent.push({ text: normalized, matches });
    if (recent.length > RECENT_QUERIES) recent.shift();

    const ranked = [...byKind.values()].sort((a, b) => compareHits(a.hits[0]!, b.hits[0]!));
    return {
      top: ranked[0]?.hits[0]?.item.entry ?? null,
      groups: ranked.map((ranking) => ({
        kind: ranking.hits[0]!.item.entry.kind,
        items: ranking.hits.map((hit) => hit.item.entry),
        total: ranking.total,
      })),
    };
  }
  return {
    searchSteps,
    search: (text, options) => {
      const steps = searchSteps(text, options);
      let step = steps.next();
      while (!step.done) step = steps.next();
      return step.value;
    },
  };
};

/**
 * The kinds of [candidates], each once, in the order their groups show for
 * [query]: by each kind's best match, as `search` orders its groups. Kinds
 * none of whose candidates match come after, in the order given (YT Music's
 * artists for a song title, say).
 */
export const searchKindOrder = (
  query: string,
  candidates: readonly SearchEntry[],
): SearchKind[] => {
  const matched = createSearchIndex(candidates)
    .search(query, { limit: 1 })
    .groups.map((group) => group.kind);
  return [...new Set([...matched, ...candidates.map((candidate) => candidate.kind)])];
};
