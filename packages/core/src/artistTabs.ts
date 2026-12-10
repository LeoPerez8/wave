/**
 * The phone's artist page as tabs: which tabs show, the one shown, its items in order and the
 * list Play and Shuffle play (docs/spec.md › Artist page).
 */

import { findInPlaylistHead } from "./findInPlaylist.ts";

/** A tab of the artist page, in the bar's order. */
export type ArtistTab = "popular" | "inLibrary" | "about";

/**
 * A tab's label, as its key in the catalogue's `library` strings: the first tab reads Songs
 * until YouTube Music's Popular list is known.
 */
export type ArtistTabLabel = "popular" | "songs" | "inLibrary" | "about";

/** A tab the bar offers, with its label. */
export interface ArtistTabEntry {
  readonly tab: ArtistTab;
  readonly label: ArtistTabLabel;
}

/** What an artist page tab's list holds, in order. A song's `index` is its place in the songs. */
export type ArtistTabItem<S, R, A> =
  /** Find in artist and the sort, on one row at the top of the songs. */
  | { readonly type: "find" }
  | { readonly type: "song"; readonly song: S; readonly index: number }
  /** "No songs match": a query found nothing among songs that have all arrived. */
  | { readonly type: "noMatch" }
  /** Skeleton rows where YouTube Music's songs will go, while it's asked. */
  | { readonly type: "skeletons" }
  /** About's description and counts, without a heading of its own: the tab names it. */
  | { readonly type: "about"; readonly about: A }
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
  | { readonly type: "similar"; readonly artists: readonly R[] };

/** A heading a tab's list has, as its key in the catalogue's `library` strings. */
export type ArtistTabHeading = "fansAlsoLike" | "yourAlbums" | "yourSongs";

/** What the page knows as it draws its tabs. */
export interface ArtistTabsInput<S, R, A extends { readonly description: string }> {
  /** The tab the owner chose this visit (Popular as it opens). */
  readonly chosen: ArtistTab;
  /** The artist's songs in the page's order (`artistSongOrder`'s). */
  readonly songs: readonly S[];
  /** Whether YouTube Music's Popular list is known: the first tab reads Popular, else Songs. */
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
  /** Whether the artist has upcoming shows to list. */
  readonly shows: boolean;
  /** Whether the page has a Stats block. */
  readonly stats: boolean;
  /** In Library over [songs] with the filter on (`inLibraryFilter`'s answer). */
  readonly inLibrary: { readonly offered: boolean; readonly rows: readonly S[] };
  /** Whether the Library has albums of the artist: In Library opens on their shelf. */
  readonly libraryAlbums: boolean;
}

/** What the page draws: its tabs, the one shown, that tab's items and what Play and Shuffle play. */
export interface ArtistTabsView<S, R, A> {
  /** The tabs the bar offers, in order. */
  readonly tabs: readonly ArtistTabEntry[];
  /** The tab shown: the one chosen, or the first when that one isn't offered. */
  readonly tab: ArtistTab;
  readonly items: readonly ArtistTabItem<S, R, A>[];
  readonly play: readonly S[];
}

/** Whether About has anything to show: a description, shows, stats or similar artists. */
const aboutItems = <S, R, A extends { readonly description: string }>({
  about,
  shows,
  stats,
  similar,
}: ArtistTabsInput<S, R, A>): ArtistTabItem<S, R, A>[] => [
  ...(about !== null && about.description.trim() !== "" ? [{ type: "about" as const, about }] : []),
  ...(shows ? [{ type: "shows" as const }] : []),
  ...(stats ? [{ type: "stats" as const }] : []),
  ...(similar.length > 0
    ? [
        { type: "section" as const, label: "fansAlsoLike" as const },
        { type: "similar" as const, artists: similar },
      ]
    : []),
];

/**
 * A songs tab's list: Find and the sort, then the songs, or the songs Find found, each keeping
 * its place; "No songs match" once every song is in (`findInPlaylistHead`), and skeleton rows
 * while YouTube Music's are still asked.
 */
const songItems = <S, R, A>({
  songs,
  found,
  settled,
}: Pick<ArtistTabsInput<S, R, never>, "songs" | "found" | "settled">): ArtistTabItem<S, R, A>[] => {
  const places = found ?? songs.map((_, index) => index);
  const items: ArtistTabItem<S, R, A>[] = [{ type: "find" }];
  for (const index of places)
    if (index in songs) items.push({ type: "song", song: songs[index]!, index });
  if (findInPlaylistHead(found, settled) === "noMatch") items.push({ type: "noMatch" });
  if (!settled) items.push({ type: "skeletons" });
  return items;
};

/**
 * The artist page's tabs over what the page knows ([input]): the first tab, Popular (Songs with
 * no Popular list); In Library while the filter offers it, the songs have settled and the
 * Popular list is known; then About when it has anything in it. Also the tab shown, falling back
 * to the first; its items; and what Play and Shuffle play: In Library's songs there, Popular's
 * everywhere else. [input]'s `found` is Find's answer over the songs the tab plays.
 */
export const artistTabItems = <S, R, A extends { readonly description: string }>(
  input: ArtistTabsInput<S, R, A>,
): ArtistTabsView<S, R, A> => {
  const { songs } = input;
  const about = aboutItems(input);
  const tabs: ArtistTabEntry[] = [
    { tab: "popular", label: input.popularKnown ? "popular" : "songs" },
    // With no Popular list the first tab already holds the Library's songs alone.
    ...(input.inLibrary.offered && input.settled && input.popularKnown
      ? [{ tab: "inLibrary" as const, label: "inLibrary" as const }]
      : []),
    ...(about.length > 0 ? [{ tab: "about" as const, label: "about" as const }] : []),
  ];
  const tab = tabs.some((entry) => entry.tab === input.chosen) ? input.chosen : tabs[0]!.tab;
  if (tab === "inLibrary") {
    const { rows } = input.inLibrary;
    const { found } = input;
    // A query narrows the songs under the field: Your albums and the count step aside. The tab
    // shows only once the songs have settled.
    const items: ArtistTabItem<S, R, A>[] = [
      ...(found === null && input.libraryAlbums
        ? [{ type: "section" as const, label: "yourAlbums" as const }, { type: "albums" as const }]
        : []),
      ...(found === null
        ? [{ type: "countedSection" as const, label: "yourSongs" as const, count: rows.length }]
        : []),
      ...songItems<S, R, A>({ songs: rows, found, settled: true }),
    ];
    return { tabs, tab, items, play: rows };
  }
  const items = tab === "about" ? about : songItems<S, R, A>(input);
  // About plays Popular's songs.
  return { tabs, tab, items, play: songs };
};
