/**
 * Library › Genres (#2854): the genre families, the genres each holds and every genre with its
 * family's name, from the stored genres and their counts. The phone and the desktop share it. No
 * song is read: the work follows the number of genres.
 */
import { genreBarShare, largestGenre } from "./browse.ts";
import { sortNames, type BrowseSort } from "./browseSort.ts";
import { en, type Catalogue } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import { genreFindText, type PlaylistFindText } from "./findInPlaylist.ts";
import { isSoulAndFunk, listedGenreParts } from "./funkGenre.ts";
import {
  ALTERNATIVE_FAMILY,
  GENRE_FAMILIES,
  genreFamilyName,
  genreTagKey,
  genreFamily,
  isAlternativeKey,
  NOISE_FAMILY,
  type GenreFamily,
} from "./genreMixes.ts";
import { shownGenre } from "./genreNames.ts";
import { compareStrings, sortKey } from "./library.ts";

/** A stored genre with its songs counted. */
export interface CountedGenre {
  readonly id: number;
  readonly name: string;
  readonly sort: string;
  readonly trackCount: number;
  /**
   * How many of its songs are in another genre too, for each such genre. Two genres' songs in
   * common are said by one of them alone; absent when it has none to say.
   */
  readonly shared?: readonly { readonly genreId: number; readonly trackCount: number }[];
}

/** A genre as the list shows it: by its shown name (`shownGenre`), with its family's under it. */
export type ListedGenre<G> = G & {
  /** The families it is in, or null when it is named as its only one. */
  readonly line: string | null;
};

/** A genre family with the genres the Library has of it. */
export interface ListedFamily<G> {
  /** Tells it apart from the others, whatever the language. */
  readonly key: string;
  readonly name: string;
  readonly sort: string;
  /** Its songs, one in two of its genres once. */
  readonly trackCount: number;
  /** Most songs first, then by name. */
  readonly genres: readonly G[];
  /** Its genres' names, or null when its only genre has its name. */
  readonly line: string | null;
}

/** A family or a genre as a row of its own, before any family unfolds. */
export type GenreListEntry<G> =
  | { readonly kind: "family"; readonly key: string; readonly family: ListedFamily<G> }
  | { readonly kind: "genre"; readonly key: string; readonly genre: G };

/** What a family's or a genre's row shows besides its name and count. */
interface ShownLine {
  /** The names under its own: a closed family's genres, or a genre's families outside its own. */
  readonly line: string | null;
  /** Its bar as a share of the row (`genreBarShare`), a scale that Find narrowing the list keeps. */
  readonly share: number;
}

/** A row of the list. */
export type GenreListRow<G> =
  | (ShownLine & {
      readonly kind: "family";
      readonly key: string;
      readonly family: ListedFamily<G>;
      /** Null for a family of one genre: it opens that genre and has nothing to unfold. */
      readonly open: boolean | null;
    })
  | (ShownLine & { readonly kind: "genre"; readonly key: string; readonly genre: G })
  /** An open family's Play and Shuffle. */
  | { readonly kind: "play"; readonly key: string; readonly family: ListedFamily<G> }
  /** A genre under its open family, measured against that family's largest. */
  | (ShownLine & {
      readonly kind: "familyGenre";
      readonly key: string;
      readonly genre: G;
      readonly family: ListedFamily<G>;
      readonly last: boolean;
    });

/** What Library › Genres lists: the genre families, or every genre on its own. */
export type GenreView = "families" | "genres";

/** The view a device keeps, from what it [saved]: families until the owner changes it. */
export const readGenreView = (saved: unknown): GenreView =>
  saved === "genres" ? "genres" : "families";

/** The Library's families and genres, in the chosen order. */
interface GenreFamilyList<G> {
  readonly families: readonly ListedFamily<G>[];
  readonly genres: readonly G[];
  /** The rows of each view, and what Find looks through in either: the families, then the genres. */
  readonly familyEntries: readonly GenreListEntry<G>[];
  readonly genreEntries: readonly GenreListEntry<G>[];
  readonly findEntries: readonly GenreListEntry<G>[];
}

/** The store's name for soul, American funk or Brazilian funk: it never says which (#2854). */
const SOUL_AND_FUNK: GenreFamily = { key: genreTagKey("Soul & Funk"), name: "Soul & Funk" };
/** The families the list has whatever the tags: only these hold genres of different names. */
export const LISTED_FAMILIES: readonly GenreFamily[] = [
  ...GENRE_FAMILIES,
  NOISE_FAMILY,
  SOUL_AND_FUNK,
  ALTERNATIVE_FAMILY,
];
const KNOWN = new Set(LISTED_FAMILIES.map((family) => family.key));

const knownFamily = (tag: string): GenreFamily | null => {
  if (isSoulAndFunk(tag)) return SOUL_AND_FUNK;
  if (isAlternativeKey(genreTagKey(tag))) return ALTERNATIVE_FAMILY;
  const family = genreFamily(tag);
  return family !== null && KNOWN.has(family.key) ? family : null;
};

/**
 * The families a stored genre is in here: those its tag names, or itself when it names none, so
 * no genre is left out. "Soul & Funk" and "Alternative" are families of their own, unlike in the
 * mixes.
 */
const familiesOf = (tag: string): readonly GenreFamily[] => {
  const named = new Map(
    listedGenreParts(tag).flatMap((part) => {
      const family = knownFamily(part);
      return family === null ? [] : [[family.key, family] as const];
    }),
  );
  // A tag of punctuation alone has no key to compare.
  return named.size > 0 ? [...named.values()] : [{ key: genreTagKey(tag) || tag, name: tag }];
};

/**
 * `familiesOf` the genre stored as [tag], each named in [strings]' language. One that is its own
 * family is named as its row is ([shown], `shownGenre`).
 */
export const listedFamilies = (
  tag: string,
  shown: string,
  strings: Catalogue,
): readonly GenreFamily[] =>
  familiesOf(tag).map(({ key, name }) => ({
    key,
    name: KNOWN.has(key) ? genreFamilyName(name, strings) : shown,
  }));

/** The families' keys, by the names the app shows for them in any language. */
const FAMILY_NAMES: ReadonlyMap<string, string> = new Map(
  [en, ptBR].flatMap((strings) =>
    [...GENRE_FAMILIES, ALTERNATIVE_FAMILY].map(
      ({ key, name }) => [genreTagKey(genreFamilyName(name, strings)), key] as const,
    ),
  ),
);

/**
 * What a genre's or a family's [name] is told apart by: its case, spaces and punctuation don't
 * count, nor does the language a family is named in ("Samba & Pagode", "Samba e Pagode").
 */
export const genreNameKey = (name: string): string => {
  const key = genreTagKey(name);
  return FAMILY_NAMES.get(key) ?? (key || name);
};

/** Whether two genres or families read the same, whatever their case, spaces or punctuation. */
const isSameName = (a: string, b: string): boolean =>
  a === b || (genreTagKey(a) !== "" && genreTagKey(a) === genreTagKey(b));

/** [names] on one line, or null when there is only [own]. */
const lineUnless = (own: string, names: readonly string[]): string | null =>
  names.length === 1 && isSameName(names[0]!, own) ? null : names.join(", ");

/** The songs of [genres], one in two of them once. */
const songsOf = (genres: readonly CountedGenre[]): number => {
  const held = new Set(genres.map((genre) => genre.id));
  return genres.reduce(
    (songs, { trackCount, shared = [] }) =>
      shared.reduce(
        (left, pair) => (held.has(pair.genreId) ? left - pair.trackCount : left),
        songs + trackCount,
      ),
    0,
  );
};

/** The families and genres of the [stored] genres, named in [strings]' language, in [sort]'s order. */
export const genreFamilyList = <G extends CountedGenre>(
  stored: readonly G[],
  strings: Catalogue,
  sort: BrowseSort,
): GenreFamilyList<ListedGenre<G>> => {
  const held = new Map<string, { name: string; genres: ListedGenre<G>[] }>();
  const all = stored.map((genre): ListedGenre<G> => {
    const shown = shownGenre(genre, strings);
    const known = listedFamilies(genre.name, shown.name, strings);
    const listed = {
      ...shown,
      line: lineUnless(
        shown.name,
        known.map((family) => family.name),
      ),
    };
    for (const { key, name } of known) {
      const family = held.get(key);
      if (family === undefined) held.set(key, { name, genres: [listed] });
      else family.genres.push(listed);
    }
    return listed;
  });
  const families = sortNames(
    [...held].map(([key, { name, genres }]): ListedFamily<ListedGenre<G>> => {
      genres.sort((a, b) => b.trackCount - a.trackCount || compareStrings(a.sort, b.sort));
      return {
        key,
        name,
        sort: sortKey(name),
        trackCount: songsOf(genres),
        genres,
        line: lineUnless(
          name,
          genres.map((genre) => genre.name),
        ),
      };
    }),
    sort,
  );
  const genres = sortNames(all, sort);
  const familyEntries = families.map(
    (family) => ({ kind: "family", key: `family:${family.key}`, family }) as const,
  );
  const genreEntries = genres.map(
    (genre) => ({ kind: "genre", key: `genre:${genre.id}`, genre }) as const,
  );
  const saidByFamily = new Set(
    families.flatMap((family) => (family.line === null ? [family.genres[0]!.id] : [])),
  );
  return {
    families,
    genres,
    familyEntries,
    genreEntries,
    findEntries: [
      ...familyEntries,
      ...genreEntries.filter((entry) => !saidByFamily.has(entry.genre.id)),
    ],
  };
};

/** What [entry] is named, sorted and found by. */
export const genreEntryNamed = <G>(entry: GenreListEntry<G>): G | ListedFamily<G> =>
  entry.kind === "family" ? entry.family : entry.genre;

/** What Find looks for in [entry]. */
export const genreEntryFindText = (
  entry: GenreListEntry<{ readonly name: string }>,
): PlaylistFindText => genreFindText(genreEntryNamed(entry).name);

/**
 * The rows of [entries], some of [list]'s, with the families whose key is in [open] unfolded in
 * place. A bar is as long as its family or genre is against the largest of the whole list.
 */
export const genreListRows = <G extends ListedGenre<CountedGenre>>(
  list: GenreFamilyList<G>,
  entries: readonly GenreListEntry<G>[],
  open: ReadonlySet<string>,
): readonly GenreListRow<G>[] => {
  const largestFamily = largestGenre(list.families);
  const largest = largestGenre(list.genres);
  return entries.flatMap((entry): readonly GenreListRow<G>[] => {
    if (entry.kind === "genre") {
      const { line, trackCount } = entry.genre;
      return [{ ...entry, line, share: genreBarShare(trackCount, largest) }];
    }
    const { family } = entry;
    const row = {
      ...entry,
      line: family.line,
      share: genreBarShare(family.trackCount, largestFamily),
    };
    if (family.genres.length === 1) return [{ ...row, open: null }];
    if (!open.has(family.key)) return [{ ...row, open: false }];
    return [
      // Its genres are listed below.
      { ...row, line: null, open: true },
      { kind: "play", key: `play:${family.key}`, family },
      ...family.genres.map((genre, index) => ({
        kind: "familyGenre" as const,
        key: `familyGenre:${family.key}:${genre.id}`,
        genre,
        family,
        line: null,
        share: genreBarShare(genre.trackCount, family.genres[0]!.trackCount),
        last: index === family.genres.length - 1,
      })),
    ];
  });
};

/** How much lighter each part of a family's bar is than the one before. */
const SHADE_STEP = 0.23;
/** The most parts a bar has: a fifth shade would be lost on its track. */
const BAR_PARTS = 4;

/**
 * A family's bar, split by its [genres] in shades of one colour: each part's songs, which give it
 * its share of the bar, and its opacity. The last part takes every genre after the third.
 */
export const familyBarParts = (
  genres: readonly { readonly trackCount: number }[],
): readonly { readonly songs: number; readonly shade: number }[] =>
  genres.slice(0, BAR_PARTS).map(({ trackCount }, index) => ({
    songs:
      index < BAR_PARTS - 1
        ? trackCount
        : genres.slice(index).reduce((songs, genre) => songs + genre.trackCount, 0),
    shade: 1 - index * SHADE_STEP,
  }));
