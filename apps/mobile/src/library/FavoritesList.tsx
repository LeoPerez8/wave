import { useListScroll } from "@/lib/useListScroll";
import { useScreenContent } from "@/lib/screenTiming";
import { type LegendListRef } from "@legendapp/list/react-native";
import IconStar from "@tabler/icons-react-native/IconStar";
import {
  favoriteEntryKey,
  favoriteLastPlayed,
  favoriteLastPlayedLabel,
  favoriteSpineKeys,
  formatNumber,
  lastPlayedGroups,
  sameSongSort,
  sortFavoriteEntries,
  type FavoriteEntry,
  type FavoritePlays,
  type LastPlayedGroup,
  type RowMenuAction,
  type SongSort,
} from "@wave/core";
import type { FavoriteRow } from "@wave/client";
import { useTabScrollToTop } from "@/lib/useTabScrollToTop";
import { useCallback, useMemo, useRef, useState, type ReactElement } from "react";
import { useWindowDimensions, View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, favoriteRowHeight, grid } from "@/catalog/grid";
import { SECTION_HEAD } from "@/catalog/sectionHead";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { useLocalisation, currentLocalisation } from "@/localisation/localisation";
import type { MenuChoice } from "@/overlay/MenuChoices";
import { showToast } from "@/overlay/toast";
import { playPlaylist } from "@/playback/actions";
import { openTrackActions, openUnsearchedActions, type MenuOptions } from "@/playback/ActionsMenu";
import type { ActionItems, TrackItem } from "@/playback/actionTargets";
import { runTrackSwipe } from "@/playback/rowSwipe";
import { useDragSelect } from "@/selection/useDragSelect";
import { useListSelection } from "@/selection/useListSelection";
import { SongList, type SongListSelection } from "@/songs/SongList";
import {
  librarySongEntry,
  SINGLE_KIND_SONG_CARD,
  type SongListEntry,
} from "@/songs/songListSources";
import { DownloadProgressLine } from "@/ytmusic/DownloadGroupControls";
import { openYtSongActions, runYtSongSwipe } from "@/ytmusic/YtSongActions";
import { listDownloadAction, useFavoritesDownloadButton } from "@/ytmusic/YtSongList";

import { unstarFavoritesWithoutFile } from "./favorites";
import { useDragSelectPreview } from "./dragSelectPreview.ts";
import { FavoritesExportLine } from "./FavoritesExportLine";
import { entryText, FindFrame, FindHead, useFindInLegendList } from "./FindInPlaylist";
import { SpineHead } from "./SpineHead";
import { useFavoriteEntries, useFavoritePlays } from "./hooks";
import { LibraryReadFeedback } from "./LibraryReadFeedback";
import { SongSortButton } from "./SongSortButton";
import { useSongSort } from "./songSort";
import { ListIntroLayout, songCount } from "./TrackList";
import { explainUnavailable, openUnavailableEntryActions } from "./UnavailableEntry";
import { useSpine } from "./useSpine";

/** Tapping a favorite plays the Favorites list from it. */
const FAVORITES_CONTEXT = { kind: "favorites", id: null } as const;

type Entry = FavoriteEntry<FavoriteRow>;

/** A Last played group's head (`lastPlayedGroups`), a row of its own in the list. */
interface GroupHead {
  readonly head: LastPlayedGroup;
}

/** A row of the list: a favorite, or under Last played a group's head. */
type Item = Entry | GroupHead;

const isHead = (item: Item): item is GroupHead => "head" in item;

/**
 * A group head's height: a label head (`SECTION_HEAD`), with the first section's 24dp lead under
 * the list's head instead of 40dp.
 */
const groupHeadHeight = (first: boolean): number =>
  first ? SECTION_HEAD - CELL * 2 : SECTION_HEAD;

const itemKey = (item: Item): string =>
  isHead(item) ? `group:${item.head.kind}` : favoriteEntryKey(item);

const NO_KEYS: readonly string[] = [];
const NO_ENTRIES: readonly Entry[] = [];

/**
 * A favorite's row: a Library song as the Library shows it (missing songs
 * dimmed, as ever), one without a file as a playlist's YT Music entry
 * (streamed; dimmed and still while it can't play: YT Music off, offline),
 * an unsearched one as any song, an unavailable one dimmed.
 */
const favoriteRow = (entry: Entry): SongListEntry => {
  switch (entry.source) {
    case "library":
      return librarySongEntry(entry.track, SINGLE_KIND_SONG_CARD);
    case "stream":
      return {
        source: { kind: "ytMusic", song: entry.song },
        state: SINGLE_KIND_SONG_CARD,
        gated: true,
      };
    case "unsearched":
      return {
        source: { kind: "unsearched", song: entry.song },
        state: SINGLE_KIND_SONG_CARD,
        facts: {
          streamed: true,
          unsearched: true,
          artistNames: entry.song.artists,
          favorite: true,
        },
      };
    case "unavailable":
      return { source: { kind: "unavailable", song: entry.song }, state: SINGLE_KIND_SONG_CARD };
  }
};

const shownRows = new WeakMap<Entry, SongListEntry>();

/** [favoriteRow], kept per entry as read: the list asks for rows on every layout. */
const shownRow = (item: Item): SongListEntry | null => {
  if (isHead(item)) return null;
  const entry = item;
  let shown = shownRows.get(entry);
  if (shown === undefined) {
    shown = favoriteRow(entry);
    shownRows.set(entry, shown);
  }
  return shown;
};

/** Whether the selection bar can act on it: an unavailable song has nothing to act on. */
const checkable = (entry: Entry): boolean => entry.source !== "unavailable";

/** A row selection can check: a favorite still in the library, never a group head. */
const checkableItem = (item: Item): boolean => !isHead(item) && checkable(item);

/** The selection bar acts on the checked songs, the Library's and YT Music's alike. */
const tracksOf = (selected: readonly Entry[]): ActionItems => ({
  kind: "track",
  items: selected.flatMap((entry): TrackItem[] =>
    entry.source === "library"
      ? [{ song: entry.track }]
      : entry.source === "stream"
        ? [{ ytSong: entry.song }]
        : entry.source === "unsearched"
          ? [{ unsearched: entry.song, favoriteId: entry.favoriteId }]
          : [],
  ),
});

/**
 * Plays Favorites from [startIndex] (or from the top, or shuffled) as a
 * playlist plays (`playPlaylist`): the Library's files, the rest streamed;
 * an unavailable song tapped says why it doesn't play.
 */
const playFavorites = (
  entries: readonly Entry[],
  startIndex: number | undefined,
  shuffle = false,
): void => {
  const tapped = startIndex === undefined ? undefined : entries[startIndex];
  if (tapped?.source === "unavailable") {
    explainUnavailable(tapped.song);
    return;
  }
  void playPlaylist(entries, startIndex, FAVORITES_CONTEXT, { shuffle }).then((notice) => {
    if (notice !== null) void showToast(notice);
  });
};

/** Remove from Favorites, for a favorite without a file whose menu has no star of its own. */
const unstarEntry = (favoriteId: string): MenuChoice => ({
  action: "unfavorite",
  label: currentLocalisation().strings.itemActions.labels.unfavorite,
  onPress: () => void unstarFavoritesWithoutFile([favoriteId]),
});

/** A favorite's menu: a Library song's, or the YT Music song's (its star is Remove from Favorites). */
const openFavoriteActions = (entry: Entry, options: MenuOptions): void => {
  switch (entry.source) {
    case "library":
      openTrackActions(entry.track, options);
      return;
    case "stream":
      openYtSongActions(entry.song, options);
      return;
    case "unsearched":
      openUnsearchedActions(entry.song, {
        ...options,
        extraEntries: [...(options.extraEntries ?? []), unstarEntry(entry.favoriteId)],
      });
      return;
    case "unavailable":
      openUnavailableEntryActions(entry.song, undefined, [unstarEntry(entry.favoriteId)]);
  }
};

const swipeFavorite = (entry: Entry, shown: RowMenuAction): void => {
  if (entry.source === "library")
    runTrackSwipe({ kind: "track", items: [{ song: entry.track }] }, shown);
  else if (entry.source === "stream") runYtSongSwipe(entry.song, shown);
  else if (entry.source === "unsearched")
    runTrackSwipe(
      { kind: "track", items: [{ unsearched: entry.song, favoriteId: entry.favoriteId }] },
      shown,
    );
};

/**
 * Library › Favorites: every starred song, the Library's and the favorites
 * without a file together, in the sort you chose (most recently starred
 * first until then). Tap plays the list from the song, long-press opens its
 * menu, whose Select starts selection mode.
 */
export function FavoritesList({ empty }: { empty: string }) {
  const { strings } = useLocalisation();
  const starred = useFavoriteEntries();
  const sort = useSongSort("favorites");
  const byLastPlayed = sort.key === "lastPlayed";
  const plays = useFavoritePlays(byLastPlayed);
  const orderPlays = useOrderPlays(plays, sort);
  const entries = useMemo(
    () =>
      starred === undefined || (byLastPlayed && orderPlays === undefined)
        ? undefined
        : sortFavoriteEntries(starred, sort, lastPlayedFrom(orderPlays)),
    [starred, sort, byLastPlayed, orderPlays],
  );
  const lastPlayed = useMemo(
    (): LastPlayedView | null =>
      byLastPlayed && orderPlays !== undefined
        ? { sort, order: orderPlays, plays: plays ?? orderPlays }
        : null,
    [byLastPlayed, sort, orderPlays, plays],
  );
  // Download (Core's `favoritesDownload`): every favorite without a file and every starred
  // missing song, under the Favorites group; there only while some favorite has no file.
  const download = useFavoritesDownloadButton(entries ?? NO_ENTRIES);
  useScreenContent(entries !== undefined);
  if (entries === undefined) return <LibraryReadFeedback queryKey="favorites" list="favorites" />;

  if (entries.length === 0) {
    return (
      <View style={{ paddingHorizontal: grid.margin }}>
        <EmptyState icon={IconStar} title={strings.library.noFavorites} message={empty} />
      </View>
    );
  }

  return (
    <FavoriteRows
      entries={entries}
      lastPlayed={lastPlayed}
      spineKeys={favoriteSpineKeys(entries, sort) ?? NO_KEYS}
      header={
        <>
          <FavoritesExportLine />
          <ListIntroLayout
            line={songCount(entries.length, strings)}
            onPlay={() => playFavorites(entries, undefined)}
            onShuffle={() => playFavorites(entries, undefined, true)}
            sortControl={<SongSortButton kind="favorites" />}
            last={listDownloadAction(download.button)}
            status={<DownloadProgressLine download={download} />}
          />
        </>
      }
    />
  );
}

/** [plays] read for each favorite (Core's `favoriteLastPlayed`); none when there are none. */
const lastPlayedFrom =
  (plays: FavoritePlays | undefined) =>
  (entry: Entry): number | undefined =>
    plays === undefined ? undefined : favoriteLastPlayed(entry, plays);

/**
 * The plays the list's order comes from: those read when the sort was chosen or the screen
 * opened, kept while it stays open, so a song that just played keeps its place (its line says
 * "just now"); it moves when Favorites opens again.
 */
const useOrderPlays = (
  plays: FavoritePlays | undefined,
  sort: SongSort,
): FavoritePlays | undefined => {
  const [kept, setKept] = useState<{ sort: SongSort; plays: FavoritePlays } | null>(null);
  const current = kept !== null && sameSongSort(kept.sort, sort);
  if (plays !== undefined && !current) setKept({ sort, plays });
  return current ? kept.plays : plays;
};

/** Last played's list: its sort, the plays it was ordered by, and the latest ones for the lines. */
interface LastPlayedView {
  readonly sort: SongSort;
  readonly order: FavoritePlays;
  readonly plays: FavoritePlays;
}

/** [shown] (found or all, in order) with Last played's group heads between its runs. */
const withGroupHeads = (shown: readonly Entry[], view: LastPlayedView | null): readonly Item[] => {
  if (view === null) return shown;
  const groups = lastPlayedGroups(shown, view.sort, lastPlayedFrom(view.order));
  return groups.flatMap(({ kind, count, from }): Item[] => [
    { head: { kind, count, from } },
    ...shown.slice(from, from + count),
  ]);
};

/**
 * The rows' songs ([shownRow]). Under Last played a played song's row says how long ago it last
 * played on the right, in its length's place (Core's `favoriteLastPlayedLabel`), from the latest
 * plays: a song that just played says "just now" where it stands. TalkBack reads it in the row.
 */
const useLabelledRows = (view: LastPlayedView | null): ((item: Item) => SongListEntry | null) => {
  const { strings } = useLocalisation();
  return useMemo(() => {
    if (view === null) return shownRow;
    // Read once the list asks for its first row, so every row of these plays counts from it.
    let now: number | undefined;
    const labelled = new WeakMap<Entry, SongListEntry>();
    return (item: Item) => {
      const shown = shownRow(item);
      if (shown === null || isHead(item)) return shown;
      let row = labelled.get(item);
      if (row === undefined) {
        now ??= Date.now();
        const trailingLabel = favoriteLastPlayedLabel(item, view.plays, now, strings);
        row =
          trailingLabel === undefined
            ? shown
            : { ...shown, state: { ...shown.state, trailingLabel } };
        labelled.set(item, row);
      }
      return row;
    };
  }, [view, strings]);
};

/** The favorites' rows, with Find in Playlist above the head and the A–Z spine for name sorts. */
function FavoriteRows({
  entries,
  lastPlayed,
  spineKeys,
  header,
}: {
  entries: readonly Entry[];
  lastPlayed: LastPlayedView | null;
  spineKeys: readonly string[];
  header: ReactElement;
}) {
  const { strings, language } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const list = useRef<LegendListRef>(null);
  useTabScrollToTop(list);
  const bottomInset = useChromeInset();
  const selectable = useMemo(() => entries.filter(checkable), [entries]);
  const listSelection = useListSelection({
    items: selectable,
    keyOf: favoriteEntryKey,
    target: tracksOf,
  });
  const spine = useSpine(spineKeys, list);
  const find = useFindInLegendList(list, entries, entryText, true);
  const { listProps, scroll, scrollRef } = useListScroll(find.initialOffset, true);
  const { found, shown } = find;
  const places = useMemo(() => new Map(entries.map((entry, index) => [entry, index])), [entries]);
  const rows = useMemo(() => withGroupHeads(shown, lastPlayed), [shown, lastPlayed]);
  // Drag-select (A3), as in Songs: the spine stays available while selecting. It reads the
  // list's own rows, Last played's group heads among them, which it never checks.
  const dragSelect = useDragSelect({
    list,
    scroll: { scrollRef, scroll },
    data: rows,
    keyOf: itemKey,
    canCheck: checkableItem,
    selection: listSelection,
    // Selecting never pulls Find in Playlist into view: the edge stops where the field hides.
    scrollFloor: found === null && !find.pinned ? find.openingOffset : 0,
  });
  // The canvas starts selecting here (a held press opens no menu in the browser); its indexes
  // count the checkable songs, never Last played's group heads.
  useDragSelectPreview({
    rows: selectable,
    keyOf: favoriteEntryKey,
    start: listSelection.start,
    selection: listSelection,
    ready: selectable.length > 0,
  });
  const selection = useMemo(
    (): SongListSelection<Item> => ({
      selecting: listSelection.selecting,
      isChecked: (item) => !isHead(item) && listSelection.isChecked(item),
      toggle: (item) => {
        if (!isHead(item) && checkable(item)) listSelection.toggle(item);
      },
      start: (item) => {
        if (!isHead(item) && checkable(item)) listSelection.start(item);
      },
      checkable: checkableItem,
    }),
    [listSelection],
  );
  const onPlay = useCallback(
    (item: Item) => {
      if (!isHead(item)) playFavorites(entries, places.get(item));
    },
    [entries, places],
  );
  const onMenu = useCallback((item: Item, options: MenuOptions) => {
    if (!isHead(item)) openFavoriteActions(item, options);
  }, []);
  const onSongSwipe = useCallback((item: Item, action: RowMenuAction) => {
    if (!isHead(item)) swipeFavorite(item, action);
  }, []);
  const songRow = useLabelledRows(lastPlayed);
  const renderSlot = useCallback(
    ({ item, index }: { item: Item; index: number }) => {
      if (!isHead(item)) return null;
      const { kind, count } = item.head;
      const label = strings.library.lastPlayedGroups[kind](formatNumber(language, count));
      return (
        <View
          className="justify-end"
          style={{ height: groupHeadHeight(index === 0), paddingBottom: CELL }}
        >
          <CatalogLine header>{label}</CatalogLine>
        </View>
      );
    },
    [strings, language],
  );

  return (
    <FindFrame find={find} of="favorites">
      <SongList
        {...listProps}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ref={list}
        className="flex-1"
        data={rows}
        keyExtractor={itemKey}
        song={songRow}
        songHeight={favoriteRowHeight(fontScale)}
        // A row's "ago" changes with the plays, not with anything SongList follows: it re-renders
        // its rows when the labels do, so a song that just played says "just now" in its place.
        extraData={songRow}
        context={FAVORITES_CONTEXT}
        selection={selection}
        dragSelect={dragSelect}
        onPlay={onPlay}
        onMenu={onMenu}
        onSongSwipe={onSongSwipe}
        renderSlot={renderSlot}
        slotType={() => "lastPlayedGroup"}
        slotSize={(item) =>
          isHead(item) && item.head.from === 0 ? groupHeadHeight(true) : groupHeadHeight(false)
        }
        spine={found === null ? spine : undefined}
        contentContainerStyle={{
          paddingLeft: grid.margin,
          paddingRight: grid.margin,
          // Lets the last row scroll out from under the floating mini player (or selection bar).
          paddingBottom: bottomInset,
          minHeight: find.minHeight,
        }}
        initialScrollOffset={find.initialScrollOffset}
        ListHeaderComponent={
          <SpineHead spine={spine}>
            <FindHead find={find} header={header} of="favorites" />
          </SpineHead>
        }
      />
    </FindFrame>
  );
}
