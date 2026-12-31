import {
  createPagedRows,
  type LibrarySongSort,
  type PagedRows,
  type PlaylistFindText,
} from "@wave/core";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { registerPerfMeta } from "@/perf/perf";

import { freeTurnEffect } from "@/lib/backgroundWork";
import { namedWork } from "@/lib/stepped";
import { readFindTexts } from "./genreOrder";
import { LibraryStore } from "./LibraryStore";
import { type SongOrder, type SongSummary } from "@wave/client";
import { useSightedStore } from "@/lib/screenSight";
import { songSummariesInMemory } from "./libraryMemory";
import { libraryRows, subscribeLibraryRows } from "./libraryRows";
import { appRuntime } from "./runtime";
import { libraryQuery, useLibraryQuery, type LibraryQuery } from "./sharedQueries";

/** Stable query identity for first-read feedback and explicit recovery. */
export const songOrderQueryKey = (sort: LibrarySongSort): string =>
  `songOrder:${sort.key}:${sort.descending ? "desc" : "asc"}`;

/** One shared query per sort: every screen showing Songs in it shares one read. */
const orderQueries = new Map<string, LibraryQuery<SongOrder>>();

/** Library › Songs' query in [sort], which `readyScreens.ts` keeps for the saved sort. */
export const songOrderQuery = (sort: LibrarySongSort): LibraryQuery<SongOrder> => {
  const key = songOrderQueryKey(sort);
  let query = orderQueries.get(key);
  if (query === undefined) {
    query = libraryQuery(
      key,
      // Any change to the tracks may move, add or remove one.
      { tracks: true },
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      LibraryStore.use((store) => store.listSongOrder(sort)),
    );
    orderQueries.set(key, query);
  }
  return query;
};

/**
 * Library › Songs in [sort] as Track ids, with its spine and missing songs;
 * null until first read. Read again (and paused while out of sight) as every
 * shared Library query is.
 */
export const useSongOrder = (sort: LibrarySongSort): SongOrder | null =>
  useLibraryQuery<SongOrder | null>(songOrderQuery(sort), null);

/** What finds each Library song: a tag edit or a scan may change any of them. */
const findTextsQuery = libraryQuery(
  "songFindTexts",
  { tracks: true },
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  LibraryStore.use((store) => readFindTexts(store.songFindTexts, freeTurnEffect)).pipe(
    namedWork("Song find texts"),
  ),
);

/**
 * What finds each Library song by Track id (Find in Songs), or null until
 * read. Asked only once [wanted] (its field used), so opening Songs reads no
 * row's details; then followed as every shared Library query is.
 */
export const useSongFindTexts = (wanted: boolean): ReadonlyMap<number, PlaylistFindText> | null =>
  useLibraryQuery(wanted ? findTextsQuery : null, null);

/** Reads the rows of [ids], outside whatever asked (a scroll, a commit). */
const readSummaries = (
  ids: readonly number[],
  settle: (rows: readonly SongSummary[] | null) => void,
): void => {
  // From the Library's rows in memory when they hold them all (#1352): no read.
  const inMemory = songSummariesInMemory(ids);
  if (inMemory !== null) {
    settle(inMemory);
    return;
  }
  setTimeout(() => {
    appRuntime
      .runPromise(LibraryStore.use((store) => store.songSummaries(ids)))
      .then(settle, () => settle(null));
  }, 0);
};

/** The Songs list showing now, for a perf build's counters. */
let shownPages: PagedRows<number, SongSummary> | null = null;
registerPerfMeta("songPages", () => ({ ...shownPages?.stats() }));

const keyOf = (row: SongSummary): number => row.id;

/** The pages of a list of songs, which `usePagedSongs` fills. */
export const useSongPages = (): PagedRows<number, SongSummary> =>
  useState(() => createPagedRows({ read: readSummaries, keyOf }))[0];

/**
 * The rows of [ids] (an order's, or the songs Find in Songs found in it),
 * read into [pages] a page at a time around the rows on screen (Core's
 * `createPagedRows`). Tell it what is on screen with `view`; the version given back
 * changes whenever rows arrive. New ids (a scan, an edit, another sort, a
 * query) keep the rows read so far showing while those on screen are read
 * again, except [known]: rows read along with the ids (a genre's first page).
 */
export const usePagedSongs = (
  pages: PagedRows<number, SongSummary>,
  ids: readonly number[] | null,
  known?: readonly SongSummary[],
): number => {
  /** How many times rows have arrived: what re-renders the list. */
  const arrived = useRef(0);

  useEffect(() => {
    shownPages = pages;
    return () => {
      if (shownPages === pages) shownPages = null;
    };
  }, [pages]);

  const subscribe = useCallback(
    (onChange: () => void) =>
      pages.subscribe(() => {
        arrived.current += 1;
        onChange();
      }),
    [pages],
  );
  const version = useSyncExternalStore(subscribe, () => arrived.current);
  // Subscribe before seeding: a known first page may need no asynchronous read
  // whose answer would otherwise trigger the first redraw. Seeded before the
  // frame is drawn, so rows from memory are in the first one (#1352).
  // A change to the rows in memory (an edit the index followed) draws the rows again from them.
  const inMemory = useSightedStore(subscribeLibraryRows, libraryRows);
  useLayoutEffect(() => {
    if (ids !== null) pages.setOrder(ids, known);
  }, [pages, ids, known, inMemory]);
  return version;
};
