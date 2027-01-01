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
import { holdRows, landWithRows } from "./listJump";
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
  /**
   * The words the list is narrowed by. [query], but a commit behind it when the list also has to
   * move, for a list that finds its rows by itself (Settings › History).
   */
  readonly words: string;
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
  /** [found] as the list's head shows it: in the commit that draws the rows found. */
  readonly headed: readonly number[] | null;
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

/** Whether a list's head is the same over [found] as over [last]: its own, songs found, or none. */
const sameHead = (last: readonly number[] | null, found: readonly number[] | null): boolean =>
  last === null || found === null ? last === found : (last.length === 0) === (found.length === 0);

/** Reads those of [rows] round [index], then calls back: `prepareOrder` of the pages of a list. */
type PrepareRowsOf<T> = (rows: readonly T[], index: number, ready: () => void) => void;

/** The scroll handles of a list Find narrows. */
interface FindScroll<T> {
  readonly offset: () => number;
  /** The first row in sight. */
  readonly first?: () => number;
  /** Runs [ready] once [rows], which the list is about to show, can be drawn round [index]. */
  readonly prepare?: PrepareRowsOf<T> | undefined;
  readonly scrollTo: (y: number) => void;
  /** Runs [change] once its rows take their new places at once, with no slide. */
  readonly hold?: (change: () => void) => void;
  /**
   * Goes to [y] with the rows that have just changed, for a list that draws them a commit after it
   * is given them; false when it moves apart from them. Without it, [scrollTo].
   */
  readonly land?: (y: number) => boolean;
}

/**
 * Find in Playlist over [songs] (Core's `createFindableList`): what the
 * query finds, and the scroll position kept while it's typed. Starting a
 * query remembers where the list was; what each query finds starts at the first
 * song found, however deep the list stood, and clearing it puts the list
 * back where it was, both with the rows that belong there. Keep Find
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
  handles: FindScroll<T>,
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
  const [words, setWords] = useState("");
  // Set with the first query, in its render: from then on the list gets no initial scroll.
  const [queried, setQueried] = useState(false);
  const list = useMemo(
    () => createFindableList(songs, describe, findable),
    [songs, describe, findable],
  );
  // Keep the input responsive. Clearing must restore the full list before its saved scroll.
  const deferred = useDeferredValue(deferFilter ? words : "");
  const filter = deferFilter && hasFindQuery(words) ? deferred : words;
  // Built between frames only: the last list whose index is in answers until this one's is.
  const inTurns = indexing !== "atOnce";
  const [indexed, setIndexed] = useState<FindableList<T> | null>(null);
  // Another keystroke can arrive after indexing, while the first results still wait for their
  // rows. Use the completed index to read the new results before either change is drawn (#3370).
  const prepared = useRef<FindableList<T> | null>(null);
  const answering = inTurns && hasFindQuery(filter) ? indexed : list;
  const {
    found,
    songs: shown,
    placeOf,
  } = useMemo(
    () => (answering === null ? list.show("") : answering.show(filter)),
    [answering, list, filter],
  );
  // A list that lands draws its rows a commit after it is given them, and its head comes with them:
  // sooner, it would push the old ones out of their place (#3358).
  const landing = handles.land !== undefined;
  const [headed, setHeaded] = useState(found);
  useLayoutEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the commit the list draws its rows in
    if (landing) setHeaded((last) => (sameHead(last, found) ? last : found));
  }, [landing, found]);
  // Hidden lists never ask for a turn. A focused field prepares between keystrokes.
  const [focused, onFocusChange] = useState(false);
  const wanted = findable && (focused || hasFindQuery(query));
  const preparingFind = wanted && indexing !== "notYet";
  // The list's latest scroll handles and rows, for a change made after the render that passed them.
  const scroll = useRef(handles);
  const rows = useRef({ songs, answers: inTurns ? indexed : list });
  useLayoutEffect(() => {
    scroll.current = handles;
    rows.current = { songs, answers: inTurns ? indexed : list };
  });
  const openingOffset = placement.initialOffset;
  const current = useRef("");
  const saved = useRef<number | null>(null);
  /** The first row in sight there. */
  const savedFirst = useRef(0);
  /** The words whose results show, or null while the whole list does. */
  const showing = useRef<string | null>(null);
  /** The first song found would be out of sight where the list stands. */
  const away = useRef(false);
  /** The changes waiting for the rows of the last one. */
  const waiting = useRef<(() => void)[]>([]);
  const asked = useRef(0);
  /**
   * Makes a [change] to what the list shows. When the list has to move with it, its rows are read
   * and held first; one that comes meanwhile takes over, and makes both.
   */
  const narrow = useCallback(
    (change: () => void) => {
      const { offset, first, prepare, hold } = scroll.current;
      const y = offset();
      const finds = hasFindQuery(current.current);
      if (!inTab && finds && showing.current === null) {
        saved.current = y;
        savedFirst.current = first?.() ?? 0;
      }
      away.current = !inTab && finds && showing.current !== current.current && y > openingOffset;
      const goesBack =
        !finds && showing.current !== null && saved.current !== null && saved.current !== y;
      waiting.current.push(change);
      const turn = ++asked.current;
      const run = () => {
        if (turn === asked.current) for (const one of waiting.current.splice(0)) one();
      };
      if (hold === undefined || !(away.current || goesBack)) {
        run();
        return;
      }
      const answers = prepared.current ?? rows.current.answers;
      const next = finds ? answers?.show(current.current).songs : rows.current.songs;
      if (prepare === undefined || next === undefined) hold(run);
      else prepare(next, finds ? 0 : savedFirst.current, () => hold(run));
    },
    [inTab, openingOffset],
  );
  useEffect(() => {
    if (!preparingFind) return;
    const preparing = new AbortController();
    appRuntime
      .runPromise(runSteps(list.prepare(), freeTurnEffect).pipe(namedWork("Find in list")), {
        signal: preparing.signal,
      })
      .then(
        () => {
          if (!inTurns || preparing.signal.aborted) return;
          prepared.current = list;
          narrow(() => {
            if (!preparing.signal.aborted) setIndexed(list);
          });
        },
        () => {},
      );
    return () => {
      preparing.abort();
      prepared.current = null;
    };
  }, [list, preparingFind, inTurns, narrow]);
  const onChange = useCallback(
    (next: string) => {
      current.current = next;
      setQueried(true);
      setQuery(next);
      narrow(() => setWords(current.current));
    },
    [narrow],
  );
  const clear = useCallback(() => {
    if (current.current === "") return;
    saved.current = null;
    current.current = "";
    setQuery("");
    setWords("");
  }, []);
  // Other results are on screen, or the whole list again: go where they start, or back.
  const results = found === null ? null : filter;
  useLayoutEffect(() => {
    if (showing.current === results) return;
    showing.current = results;
    const { land, scrollTo } = scroll.current;
    if (results !== null) {
      if (away.current) (land ?? scrollTo)(0);
      away.current = false;
      return;
    }
    const y = saved.current;
    saved.current = null;
    if (y === null || land?.(y) === true) return;
    // Once the header is back: until then the end of the list is out of reach.
    const frame = requestAnimationFrame(() => (scroll.current.land ?? scroll.current.scrollTo)(y));
    return () => cancelAnimationFrame(frame);
  }, [results]);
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
      words,
      wanted,
      onFocusChange,
      onChange,
      clear,
      found,
      headed: landing ? headed : found,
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
      words,
      wanted,
      onFocusChange,
      onChange,
      clear,
      found,
      landing,
      headed,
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
 * [inTab] and [indexing] as `useFindInList`'s. [prepare] reads the rows of a list read in pages,
 * which what is on screen waits for.
 */
export function useFindInLegendList<T>(
  list: RefObject<LegendListRef | null>,
  songs: readonly T[],
  describe: (song: T) => PlaylistFindText | null,
  enabled: boolean,
  inTab = false,
  deferFilter = false,
  indexing: FindIndexing = "atOnce",
  prepare?: PrepareRowsOf<T>,
): FindInList<T> {
  return useFindInList(
    songs,
    describe,
    {
      offset: () => list.current?.getState().scroll ?? 0,
      first: () => list.current?.getState().start ?? 0,
      prepare,
      scrollTo: (y) => void list.current?.scrollToOffset({ offset: y, animated: false }),
      hold: (change) => {
        if (list.current === null) change();
        else holdRows(list.current, change);
      },
      land: (y) => list.current !== null && landWithRows(list.current, y),
    },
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
  const head = findInPlaylistHead(find.headed, allRead);
  // The rows found close up over the head's place, and it would show between them as it faded.
  const covered = findInPlaylistHead(find.found, allRead) === "none";
  return (
    <>
      {!find.pinned && <FindField find={find} of={of} aside={aside} />}
      {lead}
      <Crossfade swapKey={head ?? "found"} duration={MOTION_MS.searchCrossfade} dropsOld={covered}>
        {head === "header" ? header : head === "noMatch" ? <NoMatch of={of} /> : null}
      </Crossfade>
    </>
  );
}

/**
 * A findable list's frame, filling its parent: with Keep Find Field Visible
 * on, the field ([of]) pinned above [children] (the list and what's drawn
 * over it), so the list scrolls under it; else [children] alone. The pinned
 * field spans to the page margin whether an A–Z spine shows or not. A [note]
 * (a failed read) sits above the list too, in sight however deep it stands.
 */
export function FindFrame({
  find,
  of,
  aside,
  note,
  children,
}: {
  find: FindInList;
  of: FindableListKind;
  aside?: ReactNode;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View className="flex-1">
      {find.pinned && (
        <View style={{ paddingHorizontal: grid.margin }}>
          <FindField find={find} of={of} aside={aside} />
        </View>
      )}
      {note !== undefined && <View style={{ paddingHorizontal: grid.margin }}>{note}</View>}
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
