import { useRowDirections } from "./useRowDirections";
import {
  ytDownloadStatus,
  type QueueContext,
  type RowMenuAction,
  type RowSwipeActions,
  type RowSwipeSide,
} from "@wave/core";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import type { AccessibilityActionInfo } from "react-native";

import { useFavoriteIds, useFavoriteWithoutFileVideos } from "@/library/favorites";
import { noteIgnoredTap } from "@/lib/ignoredTap";
import { countInteraction } from "@/lib/interactionCounts";
import { useSightedStore } from "@/lib/screenSight";
import type { MenuOptions } from "@/playback/ActionsMenu";
import { useCurrentPlayingIds } from "@/playback/hooks";
import { unavailableStreamedVideos } from "@/playback/PlayHistory";
import { ytMusicEnabled, useYtMusicEnabled } from "@/settings/ytMusic";
import { useSongListDownloads } from "@/ytmusic/YtDownloads";
import { online, subscribeConnectivity } from "@/native/waveNative";

import { createRowChecks } from "./rowChecks";
import { SongRow, type SongRowActions } from "./SongRow";
import { createSongListModel, type SongRowPresentation } from "./songListModel";
import type { SongListEntry } from "./songListSources";
import { songRowState, type SongListSnapshot } from "./songRowState";
import { useLocalisation } from "@/localisation/localisation";

export interface SongListSelection<T> {
  readonly selecting: boolean;
  readonly isChecked: (item: T) => boolean;
  readonly toggle: (item: T) => void;
  readonly start: (item: T) => void;
  /** Rows that can't be checked (a playlist's unavailable entry) do nothing while selecting. */
  readonly checkable?: ((item: T) => boolean) | undefined;
}

/** What a list of songs, or a capped preview of them, tells its rows. */
export interface SongRowsOptions<T> {
  readonly data: readonly T[];
  /** Optional index of this exact order, returning the last row with a given key. */
  readonly rowLookup?: ((key: string) => T | undefined) | undefined;
  readonly keyExtractor: (item: T, index: number) => string;
  /** Null delegates a typed non-song slot to the list's renderSlot. */
  readonly song: (item: T) => SongListEntry | null;
  /**
   * Rows without a length or star cell, their names in the room those took (Related's). Fixed for
   * the list's life.
   */
  readonly compact?: boolean | undefined;
  readonly context: QueueContext;
  readonly onPlay: (item: T, context: QueueContext) => void;
  readonly onMenu: (item: T, options: MenuOptions) => void;
  readonly onSongSwipe?: ((item: T, shown: RowMenuAction) => void) | undefined;
  /**
   * A swipe to Remove from Playlist or from History, or to take a song out of a smart playlist,
   * runs this instead, and the row slides out as it goes; resolving false (it couldn't) brings the
   * row back.
   */
  readonly onSongRemove?: ((item: T) => Promise<boolean> | undefined) | undefined;
  readonly selection?: SongListSelection<T> | undefined;
  /** Screen-reader actions besides the swipes' (Move up / Move down in a playlist). */
  readonly rowActions?:
    ((item: T, index: number) => readonly AccessibilityActionInfo[]) | undefined;
  readonly onRowAction?: ((item: T, name: string) => void) | undefined;
  /** Wraps a row (drag furniture); memoize the wrapper, as the row element is kept while unchanged. */
  readonly decorateRow?: ((row: ReactElement, item: T, index: number) => ReactNode) | undefined;
}

const nativeMenus =
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" && process.env.EXPO_PUBLIC_WAVE_NATIVE_MENUS === "1";
const NO_SWIPE: RowSwipeActions = { right: null, left: null };
const ignore = (): void => undefined;
/** A list not selecting: its rows show no check. */
const NOT_SELECTING = (): undefined => undefined;
const NO_ACTIONS: readonly AccessibilityActionInfo[] = [];
/** Rows kept in the element cache: about four screens. */
const ELEMENTS = 256;

interface Kept {
  readonly shown: SongRowPresentation;
  readonly right: RowMenuAction | null;
  readonly left: RowMenuAction | null;
  readonly extras: readonly AccessibilityActionInfo[];
  readonly removes: boolean;
  readonly element: ReactElement;
  readonly summary:
    Extract<SongListEntry["source"], { kind: "librarySummary" }>["song"] | undefined;
  readonly selectable: boolean;
}

/**
 * The rows of one list. It follows the playing ids, the stars, the downloads,
 * the swipe settings, the route, YT Music, the streams that refused to play
 * and, while a direction is set to Dislike, the dislikes, once for all its rows; each row gets primitives and stable keyed
 * handlers. A row whose inputs didn't change keeps its element, so React
 * skips it (and a memoized `decorateRow` wrapper) entirely.
 */
export function useSongRows<T>({
  data,
  rowLookup,
  keyExtractor,
  song,
  compact = false,
  context,
  onPlay,
  onMenu,
  onSongSwipe,
  onSongRemove,
  selection,
  rowActions,
  onRowAction,
  decorateRow,
}: SongRowsOptions<T>) {
  // Followed only while the list's screen is in sight (#722): a hidden tab renders nothing here.
  const currentIds = useCurrentPlayingIds();
  const favorites = useFavoriteIds();
  const pending = useFavoriteWithoutFileVideos();
  const downloads = useSongListDownloads();
  const ytMusic = useYtMusicEnabled();
  const { directionsOf, playDirectionsOf, settings, here, disliked } = useRowDirections(ytMusic);
  const { language } = useLocalisation();
  const unplayable = useSightedStore(
    unavailableStreamedVideos.subscribe,
    unavailableStreamedVideos.get,
  );
  const offline = !useSightedStore(subscribeConnectivity, online);
  const [model] = useState(() => createSongListModel(undefined, compact));
  const [elements] = useState(() => new Map<string, Kept>());
  const [interned] = useState(() => new Map<string, readonly AccessibilityActionInfo[]>());
  const [checks] = useState(createRowChecks);
  const items = useMemo(() => {
    if (rowLookup) return { get: rowLookup };
    const byKey = new Map<string, T>();
    data.forEach((item, index) => byKey.set(keyExtractor(item, index), item));
    return byKey;
  }, [data, keyExtractor, rowLookup]);
  const snapshot = useMemo(
    (): SongListSnapshot => ({
      playing: currentIds,
      favorites,
      pending,
      download: (job) => ytDownloadStatus(downloads, job),
      ytMusic,
      unplayable,
      offline,
      language,
    }),
    [currentIds, favorites, pending, downloads, ytMusic, unplayable, offline, language],
  );
  const latest = useRef({
    items,
    song,
    context,
    onPlay,
    onMenu,
    onSongSwipe,
    onSongRemove,
    selection,
    onRowAction,
  });
  useLayoutEffect(() => {
    latest.current = {
      items,
      song,
      context,
      onPlay,
      onMenu,
      onSongSwipe,
      onSongRemove,
      selection,
      onRowAction,
    };
  });
  const press = useCallback((key: string) => {
    const current = latest.current;
    const item = current.items.get(key);
    if (item === undefined) return;
    if (current.selection?.selecting) {
      if (current.selection.checkable?.(item) !== false) current.selection.toggle(item);
      else noteIgnoredTap("the row can't be selected", "a song row");
      return;
    }
    const entry = current.song(item);
    // A gated stream that can't play now does nothing (it reads the stores as they are now).
    if (entry?.gated === true && entry.source.kind === "ytMusic") {
      const why = !ytMusicEnabled()
        ? "YouTube Music is off"
        : !online()
          ? "offline"
          : unavailableStreamedVideos.get().has(entry.source.song.videoId)
            ? "the song can't play"
            : null;
      if (why !== null) {
        noteIgnoredTap(why, "a song row");
        return;
      }
    }
    countInteraction("songTap");
    current.onPlay(item, current.context);
  }, []);
  const menu = useCallback((key: string) => {
    const current = latest.current;
    const item = current.items.get(key);
    if (item === undefined || current.selection?.selecting) return;
    current.onMenu(
      item,
      current.selection === undefined ? {} : { onSelect: () => current.selection?.start(item) },
    );
  }, []);
  const select = useCallback((key: string) => {
    const current = latest.current;
    const item = current.items.get(key);
    if (item !== undefined && !current.selection?.selecting) current.selection?.start(item);
  }, []);
  const swipe = useCallback((key: string, side: RowSwipeSide, action: RowMenuAction) => {
    const current = latest.current;
    const item = current.items.get(key);
    if (item === undefined || current.selection?.selecting) return;
    if (
      (action === "removeFromPlaylist" || action === "removeFromHistory" || action === "takeOut") &&
      current.onSongRemove !== undefined
    )
      return current.onSongRemove(item);
    current.onSongSwipe?.(item, action);
  }, []);
  const extra = useCallback((key: string, name: string) => {
    const current = latest.current;
    const item = current.items.get(key);
    if (item !== undefined) current.onRowAction?.(item, name);
  }, []);

  /** What [item]'s row shows, or null for a non-song slot. */
  const shownOf = useCallback(
    (item: T, key: string) => {
      const entry = song(item);
      if (entry === null) return null;
      const checkable = selection?.checkable?.(item) !== false;
      const { state } = songRowState(
        entry,
        key,
        snapshot,
        selection?.selecting && checkable
          ? selection.isChecked(item)
            ? "checked"
            : "unchecked"
          : "off",
      );
      return { entry, key, state, shown: model.row(entry.source, state, key) };
    },
    [song, selection, snapshot, model],
  );

  /** The song row for [item], or null for a non-song slot. */
  const render = useCallback(
    (item: T, index: number): ReactNode | null => {
      const row = shownOf(item, keyExtractor(item, index));
      if (row === null) return null;
      const { entry, key, state, shown } = row;
      // Keep a checkable row's swipe wrapper mounted. SongRow disables its gesture and actions.
      const directions =
        onSongSwipe === undefined || (selection?.selecting && !shown.selecting)
          ? NO_SWIPE
          : entry.play !== undefined
            ? playDirectionsOf(entry.play.song, key, snapshot)
            : shown.disabled
              ? NO_SWIPE
              : directionsOf(entry, state.starred === true, state);
      const listed = rowActions?.(item, index) ?? NO_ACTIONS;
      const names = listed.map((action) => `${action.name}:${action.label ?? ""}`).join("|");
      const extras = names === "" ? NO_ACTIONS : (interned.get(names) ?? listed);
      if (names !== "" && !interned.has(names)) interned.set(names, listed);
      const removes = onSongRemove !== undefined;
      const summary =
        nativeMenus && entry.source.kind === "librarySummary" ? entry.source : undefined;
      const selectable = summary !== undefined && selection !== undefined;
      const kept = elements.get(key);
      let element: ReactElement;
      if (
        kept !== undefined &&
        kept.shown === shown &&
        kept.summary === summary?.song &&
        kept.selectable === selectable &&
        kept.right === directions.right &&
        kept.left === directions.left &&
        kept.extras === extras &&
        kept.removes === removes
      )
        element = kept.element;
      else {
        element = (
          <SongRow
            {...shown}
            onPress={press}
            onLongPress={menu}
            summaryMenu={
              summary && entry.facts
                ? {
                    id: summary.song.id,
                    facts: entry.facts,
                    select: selectable ? select : undefined,
                  }
                : undefined
            }
            onSwipe={swipe}
            swipeRight={directions.right}
            swipeLeft={directions.left}
            removes={removes}
            extraActions={extras}
            onExtraAction={extra}
          />
        );
        elements.delete(key);
        elements.set(key, {
          shown,
          summary: summary?.song,
          selectable,
          right: directions.right,
          left: directions.left,
          extras,
          removes,
          element,
        });
        if (elements.size > ELEMENTS) elements.delete(elements.keys().next().value!);
      }
      return decorateRow === undefined ? element : decorateRow(element, item, index);
    },
    [
      shownOf,
      keyExtractor,
      selection,
      onSongSwipe,
      onSongRemove,
      directionsOf,
      playDirectionsOf,
      snapshot,
      rowActions,
      interned,
      elements,
      press,
      menu,
      select,
      swipe,
      extra,
      decorateRow,
    ],
  );

  // Each row reads its check from [checks] (#2488): a new selection renders only the rows whose
  // check flipped, not every row of the list.
  const selecting = selection?.selecting === true;
  const checkable = selection?.checkable;
  const isChecked = selection?.isChecked;
  useLayoutEffect(() => {
    checks.publish(
      !selecting || isChecked === undefined
        ? NOT_SELECTING
        : (rowKey) => {
            const item = items.get(rowKey);
            if (item === undefined) return undefined;
            return checkable?.(item) !== false && isChecked(item);
          },
    );
  }, [checks, items, selecting, checkable, isChecked]);
  /**
   * Changes whenever a row may render differently, but for its check (above): the list's
   * extraData.
   */
  const state = useMemo(
    () => ({ snapshot, selecting, checkable, settings, here, disliked }),
    [snapshot, selecting, checkable, settings, here, disliked],
  );
  /**
   * The row of the item keyed [key] as it shows, without its actions or
   * swipes: the copy a drag lifts over the list, with what [decorated] its row (its grip).
   */
  const still = useCallback(
    (key: string, decorated?: Partial<SongRowActions>): ReactNode | null => {
      const item = items.get(key);
      if (item === undefined) return null;
      const row = shownOf(item, key);
      return row === null ? null : <SongRow {...row.shown} {...decorated} onPress={ignore} />;
    },
    [items, shownOf],
  );
  /** The key a tap on [item]'s row acts on, or undefined where a tap does nothing. */
  const tapKey = useCallback(
    (item: T, index: number) => {
      const key = keyExtractor(item, index);
      const row = shownOf(item, key);
      return row === null || row.shown.disabled || row.entry.source.kind === "discHeader"
        ? undefined
        : key;
    },
    [keyExtractor, shownOf],
  );
  return { render, still, model, state, press, tapKey, menu, checks };
}
