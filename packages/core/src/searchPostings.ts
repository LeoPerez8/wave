/**
 * Search's postings (#2248): which prepared entries a query can match, looked up by the first
 * letters of the query's words instead of checked one by one across the Library.
 *
 * - Each word of an entry's name files the entry under the word's first [KEY_LENGTH] letters,
 *   each length once (`b`, `be` for `beyonce`). Each word of its artist or album files it the
 *   same way in a second map, under the keys its name's words don't already have; its name
 *   spelled as one word (`compact`), in a third.
 * - A query word starts some word of every entry the word matches, so the entries filed under the
 *   word's first letters hold them all; a query spelled as one word, likewise under the compact
 *   name's. A three-word-or-longer query may have one wrong letter in a word, so it checks the
 *   two shortest query words' lists: at least one of those words is unscathed and holds every
 *   match. The candidates, and Core's matching and ranking (`searchIndexOverCandidates`), decide
 *   what each one is: the results are exactly a search over every entry's. A query of one short
 *   word matches every entry filed under it, and those filed only by their artist or album match
 *   below their name's tiers, which ranking then knows without matching the name word by word.
 * - Edits add and remove entries in place under a version: an index made before an edit sees
 *   each entry as it was (added at or before its version, not yet removed), so an earlier index
 *   keeps its results while a newer one sees the edit.
 */

import {
  type Indexed,
  type SearchCandidates,
  type SearchEntry,
  type SearchIndex,
  searchIndexOverCandidates,
  TYPO_MIN_WORDS,
} from "./search.ts";

/** How many first letters of a word file an entry. */
const KEY_LENGTH = 3;

export interface SearchPostings<E> {
  /** Entries by the first letters of each word of their name. */
  readonly names: Map<string, Indexed<E>[]>;
  /** Entries by the first letters of each word of their other texts, less their name's. */
  readonly others: Map<string, Indexed<E>[]>;
  /** Entries by the first letters of their name spelled as one word. */
  readonly compacts: Map<string, Indexed<E>[]>;
  /** Entries added by edits, with the version they were added at. */
  readonly born: Map<Indexed<E>, number>;
  /** Entries removed by edits, with the version they were removed at. */
  readonly dead: Map<Indexed<E>, number>;
  /** Bumped by each edit. */
  version: number;
}

export const createSearchPostings = <E>(): SearchPostings<E> => ({
  names: new Map(),
  others: new Map(),
  compacts: new Map(),
  born: new Map(),
  dead: new Map(),
  version: 0,
});

const file = <E>(map: Map<string, Indexed<E>[]>, key: string, item: Indexed<E>): void => {
  const list = map.get(key);
  if (list === undefined) map.set(key, [item]);
  else list.push(item);
};

/** Files [item] under the first letters of [text]'s words that aren't in [filed] yet. */
const fileWords = <E>(
  map: Map<string, Indexed<E>[]>,
  text: string,
  item: Indexed<E>,
  filed: string[],
): void => {
  for (const word of text.split(" ")) {
    const end = Math.min(word.length, KEY_LENGTH);
    for (let length = 1; length <= end; length++) {
      const key = length === word.length ? word : word.slice(0, length);
      if (filed.includes(key)) continue;
      filed.push(key);
      file(map, key, item);
    }
  }
};

/** Files [item] under its words' and compact name's first letters. */
export const addSearchPosting = <E>(postings: SearchPostings<E>, item: Indexed<E>): void => {
  const filed: string[] = [];
  fileWords(postings.names, item.name, item, filed);
  if (item.allWords.length > item.nameWords.length)
    fileWords(postings.others, item.allWords.slice(item.nameWords.length + 1), item, filed);
  const end = Math.min(item.compact.length, KEY_LENGTH);
  for (let length = 1; length <= end; length++)
    file(postings.compacts, item.compact.slice(0, length), item);
};

/**
 * One edit: [removed] leaves and [added] joins, seen by indexes made from now on
 * (`searchPostingsView`), while views made before keep what they saw.
 */
export const editSearchPostings = <E>(
  postings: SearchPostings<E>,
  removed: Indexed<E> | null,
  added: Indexed<E> | null,
): void => {
  const version = ++postings.version;
  if (removed !== null) postings.dead.set(removed, version);
  if (added !== null) {
    postings.born.set(added, version);
    addSearchPosting(postings, added);
  }
};

/** How many entries edits added or removed in place: each costs every later lookup a check. */
export const editsInSearchPostings = (postings: SearchPostings<unknown>): number =>
  postings.born.size + postings.dead.size;

/** The postings as they are now: what an index made now looks up. */
export interface SearchPostingsView<E> {
  readonly postings: SearchPostings<E>;
  readonly version: number;
}

export const searchPostingsView = <E>(postings: SearchPostings<E>): SearchPostingsView<E> => ({
  postings,
  version: postings.version,
});

const NONE: readonly Indexed<never>[] = [];

/**
 * A search index over [views] (one per catalog source, in source order): it checks only the
 * entries filed under the query's first letters.
 */
export const searchIndexOverPostings = <E extends SearchEntry>(
  views: readonly SearchPostingsView<E>[],
): SearchIndex<E> =>
  searchIndexOverCandidates<E>((query) => {
    const lists: SearchCandidates<E>[] = [];
    const short = query.wordStarts.length === 1 && query.text.length <= KEY_LENGTH;
    for (const { postings, version } of views) {
      const { born, dead } = postings;
      const live =
        born.size === 0 && dead.size === 0
          ? undefined
          : (item: Indexed<E>): boolean => {
              const from = born.get(item);
              if (from !== undefined && from > version) return false;
              const to = dead.get(item);
              return to === undefined || to > version;
            };
      let wordKeys: string[];
      if (query.words.length < TYPO_MIN_WORDS) {
        let names: readonly Indexed<E>[] = NONE;
        let others: readonly Indexed<E>[] = NONE;
        let wordKey = "";
        for (const start of query.wordStarts) {
          const key = start.slice(1, 1 + KEY_LENGTH);
          const named = postings.names.get(key) ?? NONE;
          const other = postings.others.get(key) ?? NONE;
          if (wordKey === "" || named.length + other.length < names.length + others.length) {
            names = named;
            others = other;
            wordKey = key;
          }
        }
        if (names.length > 0) lists.push({ items: names, keep: live });
        if (others.length > 0) lists.push({ items: others, keep: live, withoutNameWord: short });
        wordKeys = [wordKey];
      } else {
        const seenKeys = new Set<string>();
        const choices: {
          readonly key: string;
          readonly names: readonly Indexed<E>[];
          readonly others: readonly Indexed<E>[];
        }[] = [];
        for (const start of query.wordStarts) {
          const key = start.slice(1, 1 + KEY_LENGTH);
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          choices.push({
            key,
            names: postings.names.get(key) ?? NONE,
            others: postings.others.get(key) ?? NONE,
          });
        }
        choices.sort(
          (a, b) => a.names.length + a.others.length - (b.names.length + b.others.length),
        );
        wordKeys = [];
        for (const choice of choices.slice(0, 2)) {
          if (choice.names.length > 0) lists.push({ items: choice.names, keep: live });
          if (choice.others.length > 0)
            lists.push({ items: choice.others, keep: live, withoutNameWord: short });
          wordKeys.push(choice.key);
        }
      }
      const compacts = postings.compacts.get(query.compact.slice(0, KEY_LENGTH));
      if (compacts !== undefined) {
        // Entries with a word under a chosen key are in the lists above already.
        const filed = wordKeys.map((key) => ` ${key}`);
        lists.push({
          items: compacts,
          keep: (item) => {
            for (const start of filed) if (item.allWords.includes(start)) return false;
            return live === undefined || live(item);
          },
        });
      }
    }
    return lists;
  });
