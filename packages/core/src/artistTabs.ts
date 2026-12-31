/**
 * The phone's artist page as tabs: which tabs show, the one shown, its items in order and the
 * list Play and Shuffle play (docs/spec.md › Artist page).
 */

import { ARTIST_PAGE_SONGS } from "./artistPage.ts";
import { findInPlaylistHead } from "./findInPlaylist.ts";
import type { ArtistAwardList } from "./wikidataAwards.ts";

/** A tab of the artist page, in the bar's order. */
export type ArtistTab = "popular" | "discography" | "inLibrary" | "about";

/** Home keeps the original Popular tab identity for navigation. */
export type ArtistTabLabel = "artistHome" | "discography" | "inLibrary" | "about";

/** A tab the bar offers, with its label. */
export interface ArtistTabEntry {
  readonly tab: ArtistTab;
  readonly label: ArtistTabLabel;
}

/** A release Discography lists: newest first by its year, one without a year last. */
export interface ArtistRelease {
  readonly year: number | null;
}

/** The artist's releases by kind, each in the order the page knows them. */
export interface ArtistReleases<C> {
  /** The Library's albums, then YouTube Music's albums the Library lacks. */
  readonly albums: readonly C[];
  /** YouTube Music's singles and EPs the Library lacks. */
  readonly singles: readonly C[];
  /** The Library's albums by others the artist appears on. */
  readonly appearsOn: readonly C[];
}

/** A Discography pill: every release, or one kind of them. */
export type ArtistReleaseKind = "all" | keyof ArtistReleases<never>;

/** A Discography pill's label, as its key in the catalogue's `library` strings. */
export type ArtistReleaseKindLabel = "allReleases" | "albums" | "singlesAndEps" | "appearsOn";

/** A Discography pill, with its label. */
export interface ArtistReleaseKindEntry {
  readonly kind: ArtistReleaseKind;
  readonly label: ArtistReleaseKindLabel;
}

/** The pills in their order. */
// not UI text: catalogue keys the app looks up in its `library` strings
const RELEASE_KINDS: readonly ArtistReleaseKindEntry[] = [
  { kind: "all", label: "allReleases" },
  { kind: "albums", label: "albums" },
  { kind: "singles", label: "singlesAndEps" },
  { kind: "appearsOn", label: "appearsOn" },
];

const NO_RELEASES: ArtistReleases<never> = { albums: [], singles: [], appearsOn: [] };

/** Each tab the bar can offer, with its label: the first tab reads Home. */
// not UI text: catalogue keys the app looks up in its `library` strings
const TAB_ENTRIES = {
  artistHome: { tab: "popular", label: "artistHome" },
  discography: { tab: "discography", label: "discography" },
  inLibrary: { tab: "inLibrary", label: "inLibrary" },
  about: { tab: "about", label: "about" },
} as const satisfies Record<ArtistTabLabel, ArtistTabEntry>;

/** The headings a tab's list has, each its own key in the catalogue's `library` strings. */
// not UI text: catalogue keys the app looks up in its `library` strings
const HEADING = {
  fansAlsoLike: "fansAlsoLike",
  yourAlbums: "yourAlbums",
  yourSongs: "yourSongs",
} as const satisfies Record<ArtistTabHeading, ArtistTabHeading>;

/**
 * What an artist page tab's list holds, in order. A song's `index` is its place in the songs.
 * [C] is a Discography cover.
 */
export type ArtistTabItem<S, R, A, C = never> =
  /** Find in artist and the sort, on one row at the top of the songs. */
  | { readonly type: "find" }
  | { readonly type: "librarySummary" }
  | { readonly type: "showMore" }
  | { readonly type: "releaseShelf"; readonly covers: readonly C[] }
  | { readonly type: "song"; readonly song: S; readonly index: number }
  /** "No songs match": a query found nothing among songs that have all arrived. */
  | { readonly type: "noMatch" }
  /** Skeleton rows where YouTube Music's songs will go, while it's asked. */
  | { readonly type: "skeletons" }
  /** About's description and counts, without a heading of its own: the tab names it. */
  | { readonly type: "about"; readonly about: A }
  /** Awards: the artist's wins, grouped by award, and their source (`artistAwards`). */
  | { readonly type: "awards"; readonly awards: ArtistAwardList }
  /** The artist's upcoming shows. */
  | { readonly type: "shows" }
  /** The page's Stats block. */
  | { readonly type: "stats" }
  /** A heading, as its key in the catalogue's `library` strings. */
  | { readonly type: "section"; readonly label: ArtistTabHeading }
  /** A heading with the count of what follows it ("Your songs · 23"). */
  | { readonly type: "countedSection"; readonly label: ArtistTabHeading; readonly count: number }
  /** The shelf of the artist's albums in the Library ("Your albums"). */
  | { readonly type: "albums" }
  /** Fans might also like: one row of artists. */
  | { readonly type: "similar"; readonly artists: readonly R[] }
  /**
   * Discography's pills, one on at a time: All, then each kind with releases. Left out when
   * fewer than two kinds have any, since there's nothing to choose.
   */
  | {
      readonly type: "kinds";
      readonly kinds: readonly ArtistReleaseKindEntry[];
      readonly kind: ArtistReleaseKind;
    }
  /** A row of Discography's grid: two covers, the last row one when the count is odd. */
  | { readonly type: "covers"; readonly covers: readonly C[] }
  /** Skeleton tiles where YouTube Music's releases will go, while it's asked. */
  | { readonly type: "coverSkeletons" };

/** A heading a tab's list has, as its key in the catalogue's `library` strings. */
export type ArtistTabHeading = "fansAlsoLike" | "yourAlbums" | "yourSongs";

/** What the page knows as it draws its tabs. */
export interface ArtistTabsInput<
  S,
  R,
  A extends { readonly description: string },
  C extends ArtistRelease = never,
> {
  /** The tab the owner chose this visit (Popular as it opens). */
  readonly chosen: ArtistTab;
  /** Number of five-song batches revealed on Home during this visit. */
  readonly pageCount?: number;
  /** The separate list opened by the Home song heading has no tabs or preview limit. */
  readonly songsOnly?: boolean;
  /** The artist's songs in the page's order (`artistSongOrder`'s). */
  readonly songs: readonly S[];
  /**
   * The Library's page of an artist with songs, before it's read: the tabs it will have stand in
   * their places over an empty list.
   */
  readonly unread?: boolean;
  /** Whether YouTube Music's Popular list is known: the song heading reads Popular, else Songs. */
  readonly popularKnown: boolean;
  /**
   * Find in artist's answer over the open tab's songs (the list it plays, [songs] or In
   * Library's): the places of the songs found, or null with no query.
   */
  readonly found: readonly number[] | null;
  /** Whether the songs have settled: false while YouTube Music's are asked. */
  readonly settled: boolean;
  /** The artist's About, or null with none kept. */
  readonly about: A | null;
  /** Fans might also like, in the order they show. */
  readonly similar: readonly R[];
  /** The artist's awards (`artistAwards`'s), none when left out. */
  readonly awards?: ArtistAwardList;
  /** Whether the artist has upcoming shows to list. */
  readonly shows: boolean;
  /** Whether the page has a Stats block. */
  readonly stats: boolean;
  /** In Library over [songs] with files and favorites kept. */
  readonly inLibrary: { readonly offered: boolean; readonly rows: readonly S[] };
  /** Whether the Library has albums of the artist: In Library opens on their shelf. */
  readonly libraryAlbums: boolean;
  /** The artist's releases by kind, for Discography; none when left out. */
  readonly releases?: ArtistReleases<C>;
  /** Discography's pill the owner chose this visit (All as it opens). */
  readonly releaseKind?: ArtistReleaseKind;
}

/** What the page draws: its tabs, the one shown, that tab's items and what Play and Shuffle play. */
export interface ArtistTabsView<S, R, A, C = never> {
  /** The tabs the bar offers, in order. */
  readonly tabs: readonly ArtistTabEntry[];
  /** The tab shown: the one chosen, or the first when that one isn't offered. */
  readonly tab: ArtistTab;
  readonly items: readonly ArtistTabItem<S, R, A, C>[];
  readonly play: readonly S[];
}

/** Whether About has anything to show: a description, awards, shows, stats or similar artists. */
const aboutItems = <S, R, A extends { readonly description: string }, C extends ArtistRelease>({
  about,
  awards,
  shows,
  stats,
  similar,
}: ArtistTabsInput<S, R, A, C>): ArtistTabItem<S, R, A, C>[] => [
  ...(about !== null && about.description.trim() !== "" ? [{ type: "about" as const, about }] : []),
  ...(awards !== undefined && awards.awards.length > 0
    ? [{ type: "awards" as const, awards }]
    : []),
  ...(shows ? [{ type: "shows" as const }] : []),
  ...(stats ? [{ type: "stats" as const }] : []),
  ...(similar.length > 0
    ? [
        { type: "section" as const, label: HEADING.fansAlsoLike },
        { type: "similar" as const, artists: similar },
      ]
    : []),
];

/**
 * A songs tab's list: Find and the sort, then the songs, or the songs Find found, each keeping
 * its place; "No songs match" once every song is in (`findInPlaylistHead`), and skeleton rows
 * while YouTube Music's are still asked.
 */
const songItems = <S, R, A, C>({
  songs,
  found,
  settled,
  pageCount,
}: Pick<ArtistTabsInput<S, R, never>, "songs" | "found" | "settled" | "pageCount">): ArtistTabItem<
  S,
  R,
  A,
  C
>[] => {
  // No songs and none coming (a YouTube Music page not found, off or unanswered): nothing to find.
  if (songs.length === 0 && settled) return [];
  const limit = pageCount === undefined ? songs.length : pageCount * ARTIST_PAGE_SONGS;
  const places = found ?? Array.from({ length: Math.min(limit, songs.length) }, (_, i) => i);
  const items: ArtistTabItem<S, R, A, C>[] = [{ type: "find" }];
  for (const index of places)
    if (index in songs) items.push({ type: "song", song: songs[index]!, index });
  if (found === null && limit < songs.length) items.push({ type: "showMore" });
  if (findInPlaylistHead(found, settled) === "noMatch") items.push({ type: "noMatch" });
  if (!settled) items.push({ type: "skeletons" });
  return items;
};

/** [releases] newest first: by year, latest first, a release without a year last, ties in order. */
const newestFirst = <C extends ArtistRelease>(releases: readonly C[]): C[] =>
  releases
    .map((release, place) => ({ release, place }))
    .sort(
      (a, b) => (b.release.year ?? -Infinity) - (a.release.year ?? -Infinity) || a.place - b.place,
    )
    .map(({ release }) => release);

/** [covers] two to a row; an odd count ends on a row of one. */
const coverRows = <S, R, A, C>(covers: readonly C[]): ArtistTabItem<S, R, A, C>[] =>
  Array.from({ length: Math.ceil(covers.length / 2) }, (_, row) => ({
    type: "covers" as const,
    covers: covers.slice(row * 2, row * 2 + 2),
  }));

/**
 * Discography's list: the pills, All and each kind with releases (the chosen one, or All when
 * it has none), then that kind's releases newest first, two covers to a row, and skeleton
 * tiles while YouTube Music's releases are asked. Empty when there's nothing to show.
 */
const discographyItems = <S, R, A, C extends ArtistRelease>({
  releases = NO_RELEASES,
  releaseKind = "all",
  settled,
}: ArtistTabsInput<S, R, A & { readonly description: string }, C>): ArtistTabItem<S, R, A, C>[] => {
  const of = (kind: ArtistReleaseKind): readonly C[] =>
    kind === "all"
      ? [...releases.albums, ...releases.singles, ...releases.appearsOn]
      : releases[kind];
  const kinds = RELEASE_KINDS.filter(({ kind }) => kind === "all" || of(kind).length > 0);
  const kind = kinds.some((entry) => entry.kind === releaseKind) ? releaseKind : "all";
  return [
    ...(kinds.length > 2 ? [{ type: "kinds" as const, kinds, kind }] : []),
    ...coverRows<S, R, A, C>(newestFirst(of(kind))),
    ...(settled ? [] : [{ type: "coverSkeletons" as const }]),
  ];
};

/**
 * The artist page's tabs over what the page knows ([input]): Home with Library, songs, releases and
 * biography previews, Discography while releases are available or loading, In Library
 * as soon as there are library items, and About when it has
 * anything in it. Also the tab shown, falling back to the first; its items; and what Play and
 * Shuffle play: In Library's songs there, Popular's everywhere else. [input]'s `found` is Find's
 * answer over the songs the tab plays.
 */
export const artistTabItems = <
  S,
  R,
  A extends { readonly description: string },
  C extends ArtistRelease = never,
>(
  input: ArtistTabsInput<S, R, A, C>,
): ArtistTabsView<S, R, A, C> => {
  const { songs } = input;
  if (input.songsOnly)
    return {
      tabs: [],
      tab: "popular",
      play: songs,
      items: songItems<S, R, A, C>({ songs, found: input.found, settled: input.settled }),
    };
  const about = aboutItems<S, R, A, C>(input);
  const discography = discographyItems<S, R, A, C>(
    input.chosen === "discography" ? input : { ...input, releaseKind: "all" },
  );
  const tabs: ArtistTabEntry[] = [
    TAB_ENTRIES.artistHome,
    ...(input.unread || discography.length > 0 ? [TAB_ENTRIES.discography] : []),
    ...(input.unread || input.inLibrary.offered || input.libraryAlbums
      ? [TAB_ENTRIES.inLibrary]
      : []),
    ...(about.length > 0 ? [TAB_ENTRIES.about] : []),
  ];
  const tab = tabs.some((entry) => entry.tab === input.chosen) ? input.chosen : tabs[0]!.tab;
  if (input.unread && tab !== "about") return { tabs, tab, items: [], play: songs };
  if (tab === "inLibrary") {
    const { rows } = input.inLibrary;
    const { found } = input;
    // A query narrows the songs under the field: Your albums and the count step aside. Local rows are available while online songs load.
    const items: ArtistTabItem<S, R, A, C>[] = [
      ...(found === null && input.libraryAlbums
        ? [{ type: "section" as const, label: HEADING.yourAlbums }, { type: "albums" as const }]
        : []),
      ...(found === null
        ? [{ type: "countedSection" as const, label: HEADING.yourSongs, count: rows.length }]
        : []),
      ...songItems<S, R, A, C>({ songs: rows, found, settled: true }),
    ];
    return { tabs, tab, items, play: rows };
  }
  if (tab !== "popular")
    return { tabs, tab, items: tab === "about" ? about : discography, play: songs };
  const items: ArtistTabItem<S, R, A, C>[] = [];
  const overview = input.found === null;
  if (overview && (input.libraryAlbums || input.inLibrary.offered)) {
    items.push({ type: "librarySummary" });
    if (input.libraryAlbums) items.push({ type: "albums" });
  }
  items.push(...songItems<S, R, A, C>({ ...input, pageCount: input.pageCount ?? 1 }));
  if (overview) {
    const covers: C[] = [];
    for (const row of discography) {
      if (row.type === "covers") covers.push(...row.covers);
      if (covers.length >= 6) break;
    }
    if (covers.length) items.push({ type: "releaseShelf", covers });
    if (about[0]?.type === "about") items.push(about[0]);
  }
  return { tabs, tab, items, play: songs };
};
