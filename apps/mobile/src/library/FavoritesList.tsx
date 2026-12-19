import { useListScroll } from "@/lib/useListScroll";
import { useScreenContent } from "@/lib/screenTiming";
import { type LegendListRef } from "@legendapp/list/react-native";
import IconStar from "@tabler/icons-react-native/IconStar";
import {
  favoriteEntryKey,
  favoriteSpineKeys,
  sortFavoriteEntries,
  type FavoriteEntry,
  type RowMenuAction,
} from "@wave/core";
import type { FavoriteRow } from "@wave/client";
import { useScrollToTop } from "expo-router";
import { useCallback, useMemo, useRef, type ReactElement } from "react";
import { View } from "react-native";

import { grid } from "@/catalog/grid";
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
import { FavoritesExportLine } from "./FavoritesExportLine";
import { entryText, FindFrame, FindHead, useFindInLegendList } from "./FindInPlaylist";
import { SpineHead } from "./SpineHead";
import { useFavoriteEntries } from "./hooks";
import { LibraryReadFeedback } from "./LibraryReadFeedback";
import { SongSortButton } from "./SongSortButton";
import { useSongSort } from "./songSort";
import { ListIntroLayout, songCount } from "./TrackList";
import { explainUnavailable, openUnavailableEntryActions } from "./UnavailableEntry";
import { useSpine } from "./useSpine";

/** Tapping a favorite plays the Favorites list from it. */
const FAVORITES_CONTEXT = { kind: "favorites", id: null } as const;

type Entry = FavoriteEntry<FavoriteRow>;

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
const shownRow = (entry: Entry): SongListEntry => {
  let shown = shownRows.get(entry);
  if (shown === undefined) {
    shown = favoriteRow(entry);
    shownRows.set(entry, shown);
  }
  return shown;
};

/** Whether the selection bar can act on it: an unavailable song has nothing to act on. */
const checkable = (entry: Entry): boolean => entry.source !== "unavailable";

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
  const entries = useMemo(
    () => (starred === undefined ? undefined : sortFavoriteEntries(starred, sort)),
    [starred, sort],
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

/** The favorites' rows, with Find in Playlist above the head and the A–Z spine for name sorts. */
function FavoriteRows({
  entries,
  spineKeys,
  header,
}: {
  entries: readonly Entry[];
  spineKeys: readonly string[];
  header: ReactElement;
}) {
  const list = useRef<LegendListRef>(null);
  useScrollToTop(list);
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
  // Drag-select (A3), as in Songs: the spine and the edges scroll while selecting.
  const dragSelect = useDragSelect({
    list,
    scroll: { scrollRef, scroll },
    data: shown,
    keyOf: favoriteEntryKey,
    canCheck: checkable,
    selection: listSelection,
    covered: { top: 0, bottom: bottomInset },
    // Selecting never pulls Find in Playlist into view: the edge stops where the field hides.
    scrollFloor: found === null && !find.pinned ? find.openingOffset : 0,
  });
  const places = useMemo(() => new Map(entries.map((entry, index) => [entry, index])), [entries]);
  const selection = useMemo(
    (): SongListSelection<Entry> => ({
      ...listSelection,
      toggle: (entry) => {
        if (checkable(entry)) listSelection.toggle(entry);
      },
      start: (entry) => {
        if (checkable(entry)) listSelection.start(entry);
      },
      checkable,
    }),
    [listSelection],
  );
  const onPlay = useCallback(
    (entry: Entry) => playFavorites(entries, places.get(entry)),
    [entries, places],
  );

  return (
    <FindFrame find={find}>
      <SongList
        {...listProps}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ref={list}
        className="flex-1"
        data={shown}
        keyExtractor={favoriteEntryKey}
        song={shownRow}
        context={FAVORITES_CONTEXT}
        selection={selection}
        dragSelect={dragSelect}
        onPlay={onPlay}
        onMenu={openFavoriteActions}
        onSongSwipe={swipeFavorite}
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
            <FindHead find={find} header={header} />
          </SpineHead>
        }
      />
    </FindFrame>
  );
}
