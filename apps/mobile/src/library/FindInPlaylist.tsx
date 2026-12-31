import {
  createFindableList,
  findFieldPlacement,
  findInPlaylistHead,
  findNoMatch,
  findPlaceholder,
  findScrollOnPin,
  hasFindQuery,
  joinArtists,
  MOTION_MS,
  type FindableList,
  type FindableListKind,
  type PlaylistFindText,
} from "@wave/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";

import { CELL, grid } from "@/catalog/grid";
import { freeTurnEffect } from "@/lib/backgroundWork";
import { namedWork, runSteps } from "@/lib/stepped";
import { useLocalisation } from "@/localisation/localisation";
import { Crossfade } from "@/motion/Crossfade";
import { SearchField } from "@/search/SearchField";
import { useKeepFindVisible } from "@/settings/keepFindVisible";

import type { SongRow } from "@wave/client";
import { appRuntime } from "./runtime";

/**
 * The Find in Playlist field's height: the list starts scrolled this far
 * down, so the field waits above the page header until the list is pulled
 * down, as in Apple Music (unless Keep Find Field Visible pins it).
 */
export const FIND_FIELD_HEIGHT = grid.row + CELL;

/** Where a list whose field sits under its tabs opens: at its top, the field in its tab. */
const IN_TAB = { initialOffset: 0, minHeight: undefined } as const;

/** What finds a Library song: its title, artist and album. */
const librarySongText = (song: SongRow): PlaylistFindText => song;

/** What finds a song credited by its artists (YT Music's, an import's): title, artists, album. */
const creditedText = (song: {
  readonly title: string;
  readonly artists: readonly string[];
  readonly album: string | null;
}): PlaylistFindText => ({
  title: song.title,
  artist: joinArtists(song.artists),
  album: song.album,
});

/**
 * What finds a playlist entry or a YT Music page's song: a Library song's
 * title, artist and album, or those its source listed.
 */
export const entryText = (
  entry:
    | { readonly source: "library"; readonly track: SongRow }
    | {
        readonly source: "stream" | "unsearched" | "unavailable";
        readonly song: Parameters<typeof creditedText>[0];
      },
): PlaylistFindText =>
  entry.source === "library" ? librarySongText(entry.track) : creditedText(entry.song);

/**
 * How a list's Find index is built. "atOnce": between frames from the field's
 * first focus, or in one go when a query comes first. "inTurns", for a list of
 * thousands: only ever between frames, a query waiting for it while the list
 * shows what it did. "notYet": as "inTurns", but what finds the songs is still
 * being read, so nothing is built.
 */
export type FindIndexing = "atOnce" | "inTurns" | "notYet";

export interface FindInList<T = unknown> {
  readonly query: string;
  /** The field is focused or holds a query: what Find reads is wanted now. */
  readonly wanted: boolean;
  readonly onFocusChange: (focused: boolean) => void;
  readonly onChange: (query: string) => void;
  /**
   * Empties the query without taking the list back to where it was before it: what replaces
   * the list (an artist page's next tab) opens where it should.
   */
  readonly clear: () => void;
  /**
   * The places in the list (in its order) of the songs the query finds, or
   * null while nothing is typed: the whole list shows, with its header.
   */
  readonly found: readonly number[] | null;
  /** The songs the list shows: all of them while nothing is typed, else those found, in order. */
  readonly shown: readonly T[];
  /** The place in the whole list of the song shown at [index], for a tap to play from. */
  readonly placeOf: (index: number) => number;
  /**
   * Keep Find Field Visible is on (and the list findable): the field is
   * pinned above the list (`FindFrame`), not at its top (`FindHead`).
   */
  readonly pinned: boolean;
  /**
   * The scroll the list opens at: just past the field, or its top when the
   * field is pinned. Read once, as the list opens.
   */
  readonly initialOffset: number;
  /**
   * For the list's `initialScrollOffset`: [initialOffset] until a query is
   * first typed, then none. Legend List replays its initial scroll whenever
   * its data goes from empty back to some, hiding its rows until that scroll
   * ends: a query that found nothing and then finds songs again left the rows
   * hidden when the list was already there (a pinned field's 0), or else
   * scrolled the field out of sight (#1654).
   */
  readonly initialScrollOffset: number | undefined;
  /** Where the list opens with the field as it is now, which Keep Find Field Visible can change. */
  readonly openingOffset: number;
  /**
   * For the list's content container: tall enough that the field can always
   * scroll out of sight, however short the list; none when it's pinned.
   */
  readonly minHeight: number | undefined;
}

/**
 * Find in Playlist over [songs] (Core's `createFindableList`): what the
 * query finds, and the scroll position kept while it's typed. Starting a
 * query remembers where the list was ([offset]); clearing it puts the list
 * back there ([scrollTo]) once the full list is shown again. Keep Find
 * Field Visible turned on or off moves the open list by the field's height,
 * so its rows stay put as the field leaves or rejoins it. Off ([findable]
 * false), nothing is prepared and the list shows whole. [inTab]: the field
 * sits in the list under a page's tabs (the artist page's), not over its head,
 * so the list opens at its top, Keep Find Field Visible doesn't pin it, and clearing the query
 * leaves the list where it is: nothing over the field came or went.
 * [indexing] says when the index may be built (`FindIndexing`).
 */
export function useFindInList<T>(
  songs: readonly T[],
  describe: (song: T) => PlaylistFindText | null,
  offset: () => number,
  scrollTo: (y: number) => void,
  findable = true,
  inTab = false,
  deferFilter = false,
  indexing: FindIndexing = "atOnce",
): FindInList<T> {
  const { height } = useWindowDimensions();
  const keepVisible = useKeepFindVisible();
  const pinned = keepVisible && findable && !inTab;
  const placement = inTab
    ? IN_TAB
    : findFieldPlacement({ pinned, fieldHeight: FIND_FIELD_HEIGHT, viewportHeight: height });
  const { minHeight } = placement;
  // Read once, as the list opens.
  const [initialOffset] = useState(placement.initialOffset);
  const [query, setQuery] = useState("");
  // Set with the first query, in its render: from then on the list gets no initial scroll.
  const [queried, setQueried] = useState(false);
  const list = useMemo(
    () => createFindableList(songs, describe, findable),
    [songs, describe, findable],
  );
  // Keep the input responsive. Clearing must restore the full list before its saved scroll.
  const deferred = useDeferredValue(deferFilter ? query : "");
  const filter = deferFilter && hasFindQuery(query) ? deferred : query;
  // Built between frames only: the last list whose index is in answers until this one's is.
  const inTurns = indexing !== "atOnce";
  const [indexed, setIndexed] = useState<FindableList<T> | null>(null);
  const answering = inTurns && hasFindQuery(filter) ? indexed : list;
  const {
    found,
    songs: shown,
    placeOf,
  } = useMemo(
    () => (answering === null ? list.show("") : answering.show(filter)),
    [answering, list, filter],
  );
  // Hidden lists never ask for a turn. A focused field prepares between keystrokes.
  const [focused, onFocusChange] = useState(false);
  const wanted = findable && (focused || hasFindQuery(query));
  const preparingFind = wanted && indexing !== "notYet";
  useEffect(() => {
    if (!preparingFind) return;
    const preparing = new AbortController();
    appRuntime
      .runPromise(runSteps(list.prepare(), freeTurnEffect).pipe(namedWork("Find in list")), {
        signal: preparing.signal,
      })
      .then(
        () => {
          if (inTurns && !preparing.signal.aborted) setIndexed(list);
        },
        () => {},
      );
    return () => preparing.abort();
  }, [list, preparingFind, inTurns]);
  // The list's latest scroll handles, for a change made after the render that passed them.
  const scroll = useRef({ offset, scrollTo });
  useLayoutEffect(() => {
    scroll.current = { offset, scrollTo };
  });
  const saved = useRef<number | null>(null);
  const [restore, setRestore] = useState<{ readonly y: number } | null>(null);
  const current = useRef("");
  const onChange = useCallback(
    (next: string) => {
      const was = hasFindQuery(current.current);
      const is = hasFindQuery(next);
      if (!inTab && !was && is) saved.current = scroll.current.offset();
      if (was && !is && saved.current !== null) {
        setRestore({ y: saved.current });
        saved.current = null;
      }
      current.current = next;
      setQueried(true);
      setQuery(next);
    },
    [inTab],
  );
  const clear = useCallback(() => {
    if (current.current === "") return;
    saved.current = null;
    current.current = "";
    setQuery("");
  }, []);
  // The full list is back on screen: return to where it was.
  useEffect(() => {
    if (restore === null) return;
    const frame = requestAnimationFrame(() => scroll.current.scrollTo(restore.y));
    return () => cancelAnimationFrame(frame);
  }, [restore]);
  // The field left or rejoined the list: move it by the field, read before the list relays out.
  const placedPinned = useRef(pinned);
  useLayoutEffect(() => {
    if (placedPinned.current === pinned) return;
    placedPinned.current = pinned;
    const y = findScrollOnPin(scroll.current.offset(), FIND_FIELD_HEIGHT, pinned);
    if (saved.current !== null)
      saved.current = findScrollOnPin(saved.current, FIND_FIELD_HEIGHT, pinned);
    const frame = requestAnimationFrame(() => scroll.current.scrollTo(y));
    return () => cancelAnimationFrame(frame);
  }, [pinned]);
  return useMemo(
    () => ({
      query,
      wanted,
      onFocusChange,
      onChange,
      clear,
      found,
      shown,
      placeOf,
      pinned,
      initialOffset,
      initialScrollOffset: queried ? undefined : initialOffset,
      openingOffset: placement.initialOffset,
      minHeight,
    }),
    [
      query,
      wanted,
      onFocusChange,
      onChange,
      clear,
      found,
      shown,
      placeOf,
      pinned,
      initialOffset,
      queried,
      placement.initialOffset,
      minHeight,
    ],
  );
}

/**
 * Find in Playlist over a LegendList's [songs] (Favorites, a YT Music
 * playlist). Off ([enabled] false), nothing is prepared and the list shows whole;
 * [inTab] and [indexing] as `useFindInList`'s.
 */
export function useFindInLegendList<T>(
  list: RefObject<LegendListRef | null>,
  songs: readonly T[],
  describe: (song: T) => PlaylistFindText | null,
  enabled: boolean,
  inTab = false,
  deferFilter = false,
  indexing: FindIndexing = "atOnce",
): FindInList<T> {
  return useFindInList(
    songs,
    describe,
    () => list.current?.getState().scroll ?? 0,
    (y) => void list.current?.scrollToOffset({ offset: y, animated: false }),
    enabled,
    inTab,
    deferFilter,
    indexing,
  );
}

/**
 * The top of a findable list ([of]: a playlist, the Library's Songs or
 * Artists): the field ("Find in Playlist", unless it's pinned above the
 * list, see `FindFrame`), then the list's [header] while
 * nothing is typed, or "No songs match" ("No artists match") when the query
 * finds nothing (Core's `findInPlaylistHead`, `findNoMatch`). A list still
 * reading what it finds by ([allRead] false: a YT Music playlist's pages,
 * the Library's songs) doesn't say so yet. A [lead] sits under the field (first, when
 * it's pinned), whatever the query (Playlists' import line). An [aside] sits
 * beside the field on its row (Albums' and Artists' Favorites pill).
 */
export function FindHead({
  find,
  header,
  allRead = true,
  of,
  lead = null,
  aside,
}: {
  find: FindInList;
  header: ReactNode;
  allRead?: boolean;
  of: FindableListKind;
  lead?: ReactNode;
  aside?: ReactNode;
}) {
  const head = findInPlaylistHead(find.found, allRead);
  return (
    <>
      {!find.pinned && <FindField find={find} of={of} aside={aside} />}
      {lead}
      <Crossfade swapKey={head ?? "found"} duration={MOTION_MS.searchCrossfade}>
        {head === "header" ? header : head === "noMatch" ? <NoMatch of={of} /> : null}
      </Crossfade>
    </>
  );
}

/**
 * A findable list's frame, filling its parent: with Keep Find Field Visible
 * on, the field ([of]) pinned above [children] (the list and what's drawn
 * over it), so the list scrolls under it; else [children] alone. The pinned
 * field spans to the page margin whether an A–Z spine shows or not.
 */
export function FindFrame({
  find,
  of,
  aside,
  children,
}: {
  find: FindInList;
  of: FindableListKind;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View className="flex-1">
      {find.pinned && (
        <View style={{ paddingHorizontal: grid.margin }}>
          <FindField find={find} of={of} aside={aside} />
        </View>
      )}
      {/* The same place either way: switching keeps the list mounted. */}
      <View className="flex-1">{children}</View>
    </View>
  );
}

/**
 * The Find field, at the top of a findable list or pinned above it, with
 * [aside] after it on its row, in reading order too.
 */
export function FindField({
  find,
  of,
  aside,
}: {
  find: FindInList;
  of: FindableListKind;
  aside?: ReactNode;
}) {
  const placeholder = findPlaceholder(of, useLocalisation().language);
  const field = (
    <SearchField
      value={find.query}
      onChange={find.onChange}
      onFocusChange={find.onFocusChange}
      placeholder={placeholder}
      accessibilityLabel={placeholder}
    />
  );
  if (aside === undefined) return <View style={{ height: FIND_FIELD_HEIGHT }}>{field}</View>;
  return (
    <View className="flex-row items-center" style={{ height: FIND_FIELD_HEIGHT, gap: CELL * 1.5 }}>
      <View className="flex-1">{field}</View>
      {aside}
    </View>
  );
}

/** Under the field when the query finds nothing. */
export function NoMatch({ of }: { of: FindableListKind }) {
  const { language } = useLocalisation();
  return (
    <View style={{ paddingTop: CELL * 3 }}>
      <Text variant="subheadline" tone="secondary">
        {findNoMatch(of, language)}
      </Text>
    </View>
  );
}
