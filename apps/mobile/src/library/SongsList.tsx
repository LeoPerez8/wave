import { ReadSong } from "./ReadSong";
import { useListScroll } from "@/lib/useListScroll";
import { useScreenContent } from "@/lib/screenTiming";
import { type LegendListRef } from "@legendapp/list/react-native";
import IconMusic from "@tabler/icons-react-native/IconMusic";
import { hasFindQuery, librarySongSort } from "@wave/core";
import { useTabScrollToTop } from "@/lib/useTabScrollToTop";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { View } from "react-native";

import { SongList } from "@/songs/SongList";
import { songsListEntry } from "@/songs/songListSources";
import { grid } from "@/catalog/grid";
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
import { useScanRoots, useScanStatus } from "./hooks";
import type { SongOrder, SongRow } from "@wave/client";
import { LibraryReadFeedback, LibraryReadNote, ReadList } from "./LibraryReadFeedback";
import {
  songOrderQueryKey,
  usePagedSongs,
  useSongFindTexts,
  useSongPages,
  useSongOrder,
} from "./pagedSongs";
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
  const sort = librarySongSort(useSongSort("songs"));
  const read = useSongOrder(sort);
  const [readingAtOpen] = useState(read === null);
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
    <ReadList waited={readingAtOpen}>
      <PagedSongList
        order={order}
        sort={queryKey}
        readingAtOpen={readingAtOpen}
        orderError={read === null && orderState === "error" ? queryKey : undefined}
      />
    </ReadList>
  );
}

// Pages fill in place. Pass their version into the read so React Compiler
// rechecks the first song on arrival even when its ID stays the same (#3400).
function firstSongLoaded(
  pages: ReturnType<typeof useSongPages>,
  first: number | undefined,
  _version: number,
): boolean {
  return first !== undefined && pages.rowOf(first) !== undefined;
}

const NO_ROWS: ReadonlyMap<number, SongRow> = new Map();

/**
 * The Songs list over [order]: rows read a page at a time, the spine from the
 * order's letters, and every action on the whole order. Find in Songs waits
 * above the head until the list is pulled down; a query narrows the rows to
 * the songs found, in the order's order, and hides the spine.
 */
function PagedSongList({
  order,
  sort,
  orderError,
  readingAtOpen,
}: {
  readingAtOpen: boolean;
  order: SongOrder;
  /** The sort chosen, by its order's key. */
  sort: string;
  orderError: string | undefined;
}) {
  const { strings } = useLocalisation();
  useRenderCount("PagedSongList");
  const [opening, setOpening] = useState(readingAtOpen);
  const list = useRef<LegendListRef>(null);
  useTabScrollToTop(list);
  const bottomInset = useChromeInset();
  // Find in Songs: what finds each song is read once its field is used.
  const [findWanted, setFindWanted] = useState(false);
  const findTexts = useSongFindTexts(findWanted);
  const findTextsState = useLibraryQueryState("songFindTexts");
  const describe = useCallback((id: number) => findTexts?.get(id) ?? null, [findTexts]);
  const pages = useSongPages();
  const find = useFindInLegendList(
    list,
    order.ids,
    describe,
    true,
    false,
    false,
    findTexts === null ? "notYet" : "inTurns",
    pages.prepareOrder,
  );
  const { listProps, scroll, scrollRef } = useListScroll(find.initialOffset, true);
  if (!findWanted && find.wanted) setFindWanted(true);
  const { found, shown: shownIds } = find;
  const positions = order.index?.ids === order.ids ? order.index.positions : undefined;
  const indexed = useMemo(() => {
    if (!positions || shownIds !== order.ids) return undefined;
    const lookup = (key: string) => {
      const id = Number(key);
      if (!Number.isSafeInteger(id) || songIdKey(id) !== key) return undefined;
      const index = positions.get(id);
      return index !== undefined && shownIds[index] === id ? id : undefined;
    };
    // The list verifies the complete cell key, including any held order's suffix.
    const cellIndex = (key: string) => positions.get(Number.parseInt(key, 10));
    return { lookup, cellIndex };
  }, [order.ids, positions, shownIds]);
  const version = usePagedSongs(pages, shownIds);
  useScreenContent(shownIds.length === 0 || firstSongLoaded(pages, shownIds[0], version));
  const missing = useMemo(
    () => (order.index?.ids === order.ids ? order.index.missing : new Set(order.missing)),
    [order],
  );
  const spine = useSpineEntries(order.spine, list, { prepare: pages.prepare });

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
  const ready = firstSongLoaded(pages, first, version);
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

  const hasSummary = useCallback((id: number) => pages.rowOf(id) !== undefined, [pages]);
  const source = useCallback((id: number) => songsListEntry(id, pages.rowOf(id)), [pages]);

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

  const findFailed = hasFindQuery(find.query) && findTexts === null && findTextsState === "error";

  return (
    <FindFrame
      find={find}
      of="songs"
      note={
        <LibraryReadNote
          queryKey="songFindTexts"
          state={findFailed ? "error" : "ready"}
          list="songMatches"
        />
      }
    >
      <SongList
        {...listProps}
        {...findableSongListProps(find, spine, bottomInset, sort)}
        ref={list}
        className="flex-1"
        song={source}
        hasSummary={hasSummary}
        rowLookup={indexed?.lookup}
        cellIndex={indexed?.cellIndex}
        onLoad={() => setOpening(false)}
        decorateRow={(row, id) => (
          <ReadSong id={id} opening={opening} ready={pages.rowOf(id) !== undefined}>
            {row}
          </ReadSong>
        )}
        extraData={version}
        context={SONGS_CONTEXT}
        selection={listSelection}
        dragSelect={dragSelect}
        onPlay={(id) => {
          const start = positions ? (positions.get(id) ?? -1) : order.ids.indexOf(id);
          void playTrackIds(order.ids, missing, start, SONGS_CONTEXT);
        }}
        onViewableItemsChanged={onViewableItemsChanged}
        ListHeaderComponent={
          <SpineHead spine={spine}>
            <FindHead find={find} header={header} of="songs" />
          </SpineHead>
        }
      />
    </FindFrame>
  );
}
