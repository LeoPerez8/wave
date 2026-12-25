import { useListScroll } from "@/lib/useListScroll";
import { useScreenContent } from "@/lib/screenTiming";
import { type LegendListRef } from "@legendapp/list/react-native";
import IconMusic from "@tabler/icons-react-native/IconMusic";
import { formatNumber, hasFindQuery, librarySongSort, playedAgo } from "@wave/core";
import { useTabScrollToTop } from "@/lib/useTabScrollToTop";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { View } from "react-native";

import { SongList } from "@/songs/SongList";
import { songsListEntry } from "@/songs/songListSources";
import { CatalogLine, SECTION_HEAD } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { ScanProgressBanner } from "@/components/ScanProgressBanner";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { perfMark, useRenderCount } from "@/perf/perf";
import { playTrackIds } from "@/playback/actions";
import type { ActionItems } from "@/playback/actionTargets";

import { useDragSelectPreview } from "./dragSelectPreview.ts";
import { useDragSelect } from "@/selection/useDragSelect";
import { useListSelection } from "@/selection/useListSelection";

import { findableSongListProps } from "./findableSongList";
import { FindFrame, FindHead, useFindInLegendList } from "./FindInPlaylist";
import { folderPhrase } from "./folderPhrase";
import { useFavoritePlays, useScanRoots, useScanStatus } from "./hooks";
import type { SongOrder, SongRow } from "@wave/client";
import { LibraryReadFeedback, LibraryReadNote } from "./LibraryReadFeedback";
import { songOrderQueryKey, usePagedSongs, useSongFindTexts, useSongOrder } from "./pagedSongs";
import { songIdKey, useRowsNearScreen } from "./pagedSongRows";
import { promptForMusicFolder } from "./promptForMusicFolder";
import { songsWithIds } from "./sectionSongs";
import { SongSortButton } from "./SongSortButton";
import { useLibraryQueryState } from "./sharedQueries";
import { useSongSort } from "./songSort";
import { ListIntroLayout, songCount } from "./TrackList";
import { SpineHead } from "./SpineHead";
import { useSpineEntries } from "./useSpine";

/** Tapping a song plays the whole Songs list from it. */
const SONGS_CONTEXT = { kind: "songs", id: null } as const;

/**
 * Library › Songs: every track in the sort you chose (by title until then),
 * virtualised and read in pages for libraries of tens of thousands (#310):
 * the whole list is known as Track ids, and only the rows near the screen are
 * read. Play, Shuffle, taps and selections act on the whole list, reading
 * the rows they need when they run.
 */
export function SongsList() {
  useRenderCount("SongsList");
  const chosen = useSongSort("songs");
  const sort = librarySongSort(chosen);
  const byName = useSongOrder(sort);
  const byLastPlayed = chosen.key === "lastPlayed";
  const plays = useFavoritePlays(byLastPlayed)?.byTrack;
  const read = useMemo(
    () =>
      !byLastPlayed || byName === null
        ? byName
        : plays === undefined
          ? null
          : lastPlayedOrder(byName, plays, chosen.descending),
    [byName, byLastPlayed, plays, chosen.descending],
  );
  // Another sort's order shows until this one's is read, rather than an empty screen.
  const [last, setLast] = useState<SongOrder | null>(null);
  if (read !== null && read !== last) setLast(read);
  const order = read ?? last;
  useScreenContent(order !== null && order.ids.length === 0);
  const scanStatus = useScanStatus();
  const roots = useScanRoots();
  const { strings } = useLocalisation();
  const queryKey = songOrderQueryKey(sort);
  const orderState = useLibraryQueryState(queryKey);

  if (order === null)
    return <LibraryReadFeedback queryKey={queryKey} state={orderState} list="songs" scan />;

  if (order.ids.length === 0) {
    return (
      <View style={{ paddingHorizontal: grid.margin }}>
        <ScanProgressBanner />
        <EmptyState
          icon={IconMusic}
          title={
            scanStatus === "scanning" ? strings.library.lookingForSongs : strings.library.noSongs
          }
          message={
            scanStatus === "scanning"
              ? strings.library.songsAppearAsFound
              : strings.library.noSongsIn(folderPhrase(roots, strings))
          }
          action={
            scanStatus === "scanning" ? undefined : (
              <TextButton
                label={strings.library.chooseMusicFolder}
                onPress={() => void promptForMusicFolder()}
              />
            )
          }
        />
      </View>
    );
  }

  return (
    <PagedSongList
      order={order}
      plays={byLastPlayed ? plays : undefined}
      orderError={read === null && orderState === "error" ? queryKey : undefined}
    />
  );
}

/** Last played's group heads among the Track ids, which are positive. */
const NEVER_HEAD = -1;
const PLAYED_HEAD = -2;
const isHead = (id: number): boolean => id < 0;

/** [order] by when each song last played, name order kept among the never played. */
const lastPlayedOrder = (
  order: SongOrder,
  plays: ReadonlyMap<number, number>,
  descending: boolean,
): SongOrder => {
  const never = order.ids.filter((id) => !plays.has(id));
  const played = order.ids
    .filter((id) => plays.has(id))
    .sort((a, b) => (descending ? -1 : 1) * (plays.get(a)! - plays.get(b)!));
  return { ...order, spine: [], ids: descending ? [...played, ...never] : [...never, ...played] };
};

/** [ids] (in Last played's order) with a head over each group. */
const withHeads = (ids: readonly number[], plays: ReadonlyMap<number, number>): number[] =>
  ids.flatMap((id, index) => {
    const played = plays.has(id);
    return index > 0 && plays.has(ids[index - 1]!) === played
      ? [id]
      : [played ? PLAYED_HEAD : NEVER_HEAD, id];
  });

const NO_ROWS: ReadonlyMap<number, SongRow> = new Map();

/**
 * The Songs list over [order]: rows read a page at a time, the spine from the
 * order's letters, and every action on the whole order. Find in Songs waits
 * above the head until the list is pulled down; a query narrows the rows to
 * the songs found, in the order's order, and hides the spine.
 */
function PagedSongList({
  order,
  plays,
  orderError,
}: {
  order: SongOrder;
  /** When each song last played, under Last played. */
  plays: ReadonlyMap<number, number> | undefined;
  orderError: string | undefined;
}) {
  const { language, strings } = useLocalisation();
  useRenderCount("PagedSongList");
  const list = useRef<LegendListRef>(null);
  useTabScrollToTop(list);
  const bottomInset = useChromeInset();
  // Find in Songs: what finds each song is read once a query is first typed.
  const [findWanted, setFindWanted] = useState(false);
  const findTexts = useSongFindTexts(findWanted);
  const findTextsState = useLibraryQueryState("songFindTexts");
  const describe = useCallback((id: number) => findTexts?.get(id) ?? null, [findTexts]);
  const find = useFindInLegendList(list, order.ids, describe, true);
  const { listProps, scroll, scrollRef } = useListScroll(find.initialOffset, true);
  if (!findWanted && hasFindQuery(find.query)) setFindWanted(true);
  const { found, shown: shownIds } = find;
  const { pages, version } = usePagedSongs(shownIds);
  useScreenContent(shownIds.length === 0 || pages.row(0) !== undefined || version > 0);
  const missing = useMemo(() => new Set(order.missing), [order]);
  const spine = useSpineEntries(order.spine, list);

  // Selecting: the checked songs' full rows (what the actions need), and those
  // near the screen, read as they're needed and dropped when selecting ends.
  const [full, setFull] = useState(NO_ROWS);
  const asked = useRef(new Set<number>());
  const want = useCallback((ids: readonly number[]) => {
    const wanted = ids.filter((id) => !asked.current.has(id));
    if (wanted.length === 0) return;
    for (const id of wanted) asked.current.add(id);
    songsWithIds(wanted).then(
      (rows) => {
        if (rows.length === 0) return;
        setFull((before) => {
          const next = new Map(before);
          for (const row of rows) next.set(row.id, row);
          return next;
        });
      },
      () => {
        for (const id of wanted) asked.current.delete(id);
      },
    );
  }, []);
  // Every checked song, in the list's order, once all their rows are read.
  const target = useCallback(
    (ids: readonly number[]): ActionItems | null => {
      const items: { song: SongRow }[] = [];
      for (const id of ids) {
        const song = full.get(id);
        if (song === undefined) return null;
        items.push({ song });
      }
      return { kind: "track", items };
    },
    [full],
  );
  const listSelection = useListSelection({ items: order.ids, keyOf: songIdKey, target });
  const { selection } = listSelection;
  const dragSelect = useDragSelect({
    list,
    scroll: { scrollRef, scroll },
    data: shownIds,
    keyOf: songIdKey,
    selection: listSelection,
    // Selecting never pulls Find in Songs into view: the edge stops where the field hides.
    scrollFloor: found === null && !find.pinned ? find.openingOffset : 0,
  });
  useDragSelectPreview({
    rows: shownIds,
    keyOf: songIdKey,
    start: listSelection.start,
    selection: listSelection,
    ready: shownIds.length > 0,
  });
  const { nearScreen, onViewableItemsChanged } = useRowsNearScreen(
    shownIds,
    pages,
    selection,
    want,
  );
  useEffect(() => {
    if (selection === null) {
      asked.current.clear();
      return;
    }
    want([...selection.keys].map(Number));
    want(nearScreen());
  }, [selection, want, nearScreen]);

  if (selection === null && full !== NO_ROWS) setFull(NO_ROWS);

  // The response in the release runner's push-tracklist scenario: the first rows on screen.
  const first = order.ids[0];
  const ready = first !== undefined && pages.rowOf(first) !== undefined;
  const marked = useRef(false);
  useEffect(() => {
    // Once per visit: later reads of the rows aren't the screen opening.
    if (!ready || marked.current) return;
    const frame = requestAnimationFrame(() => {
      marked.current = true;
      perfMark("songs.rows", "page");
    });
    return () => cancelAnimationFrame(frame);
  }, [ready]);

  const [now] = useState(Date.now);
  const source = useCallback(
    (id: number) => {
      if (isHead(id)) return null;
      const entry = songsListEntry(id, pages.rowOf(id));
      const at = plays?.get(id);
      return at === undefined || entry.source.kind === "loading"
        ? entry
        : { ...entry, state: { ...entry.state, trailingLabel: playedAgo(at, now, strings) } };
    },
    [pages, plays, now, strings],
  );
  const rows = useMemo(
    () => (plays === undefined ? shownIds : withHeads(shownIds, plays)),
    [shownIds, plays],
  );
  const groups = useMemo(() => {
    const played = plays === undefined ? 0 : shownIds.filter((id) => plays.has(id)).length;
    return { played, never: shownIds.length - played };
  }, [shownIds, plays]);
  const headHeight = (index: number) => (index === 0 ? SECTION_HEAD - CELL * 2 : SECTION_HEAD);

  const header: ReactElement = (
    <View>
      <ScanProgressBanner />
      {orderError !== undefined && (
        <LibraryReadNote queryKey={orderError} state="error" list="songOrder" />
      )}
      <ListIntroLayout
        line={songCount(order.ids.length, strings)}
        onPlay={() => void playTrackIds(order.ids, missing, undefined, SONGS_CONTEXT)}
        onShuffle={() =>
          void playTrackIds(order.ids, missing, undefined, SONGS_CONTEXT, { shuffle: true })
        }
        sortControl={<SongSortButton kind="songs" />}
      />
    </View>
  );

  return (
    <FindFrame find={find} of="songs">
      <SongList
        {...listProps}
        {...findableSongListProps(find, spine, bottomInset)}
        data={rows}
        renderSlot={({ item, index }) =>
          isHead(item) ? (
            <View
              className="justify-end"
              style={{ height: headHeight(index), paddingBottom: CELL }}
            >
              <CatalogLine header>
                {item === PLAYED_HEAD
                  ? strings.library.lastPlayedGroups.played(formatNumber(language, groups.played))
                  : strings.library.lastPlayedGroups.never(formatNumber(language, groups.never))}
              </CatalogLine>
            </View>
          ) : null
        }
        slotType={() => "lastPlayedGroup"}
        slotSize={(item) => headHeight(item === rows[0] ? 0 : 1)}
        ref={list}
        className="flex-1"
        song={source}
        extraData={version}
        context={SONGS_CONTEXT}
        selection={listSelection}
        dragSelect={dragSelect}
        onPlay={(id) => void playTrackIds(order.ids, missing, order.ids.indexOf(id), SONGS_CONTEXT)}
        onViewableItemsChanged={onViewableItemsChanged}
        ListHeaderComponent={
          <SpineHead spine={spine}>
            <FindHead find={find} header={header} of="songs" allRead={findTexts !== null} />
            {found !== null && findTexts === null && (
              <LibraryReadNote queryKey="songFindTexts" state={findTextsState} list="songMatches" />
            )}
          </SpineHead>
        }
      />
    </FindFrame>
  );
}
