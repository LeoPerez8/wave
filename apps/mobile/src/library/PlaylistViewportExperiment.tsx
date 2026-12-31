import type { PlaylistEntryRow, PlaylistRow } from "@wave/client";
import { requireNativeView } from "expo";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { processColor, View, type ViewProps } from "react-native";
import {
  acceptsNativeMenuCommand,
  playlistFindText,
  swipeActionLabels,
  ytDownloadStatus,
  type NativeMenuRow,
  type RowMenuAction,
  type ShownPlaylists,
} from "@wave/core";

import { useCollaborations } from "@/collaboration/collaborativePlaylists";
import { useDislikedSongs } from "@/library/dislikes";
import { useFavoriteIds, useFavoriteWithoutFileVideos } from "@/library/favorites";
import { useCurrentPath } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { WaveAccount } from "@/native/waveAccount";
import { WaveNative, online, subscribeConnectivity } from "@/native/waveNative";
import { useReadEachRender } from "@/lib/readEachRender";
import { useSightedStore } from "@/lib/screenSight";
import { PERF_ENABLED, PERF_PAYLOAD_BYTES, perfMark } from "@/perf/perf";
import { useCurrentPlayingIds } from "@/playback/hooks";
import { prepareItemDetails, songMenuActions } from "@/playback/itemActions";
import { unavailableStreamedVideos } from "@/playback/PlayHistory";
import type { ActionItems } from "@/playback/actionTargets";
import type { ListSelection } from "@/selection/useListSelection";
import { useLyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";
import { useLongPressDelayMs } from "@/settings/longPressDelay";
import { swipeSettingsNow } from "@/settings/swipeActions";
import { useYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";
import type { SongListEntry } from "@/songs/songListSources";
import { nativeSongRowPresentation } from "@/songs/songListModel";
import { songRowState } from "@/songs/songRowState";
import { useRowDirections } from "@/songs/useRowDirections";
import { waveAccountNow } from "@/sync/waveSignedIn";
import { useThemeColor } from "@/theme/useThemeColor";
import {
  downloadGroupControlsNow,
  useOwnerPause,
  useSongListDownloads,
} from "@/ytmusic/YtDownloads";
import { knownLibraryFinder } from "@/ytmusic/libraryFinder";
import { useListDownloadLines } from "@/ytmusic/listDownloadProgress";
import { ytSongMenuChoices } from "@/ytmusic/YtSongActions";

import { preparePlaylistTimeline } from "./playlistTimeline";
import { FindFrame, FindHead, useFindInList } from "./FindInPlaylist";
import type { NativeScrollState } from "./followOwnerScroll";
import { moveShownPlaylist, pinnedPlaylists } from "./playlistOrder";
import {
  menuRowsCache,
  playlistRowMenuEntries,
  runPlaylistRowMenu,
  type PlaylistMenuContext,
} from "./playlistRowMenus";
import { usePlaylistsMenuFacts } from "./playlistsMenuFacts";
import { useMenuSoundGaps } from "./hooks";
import { rowMissingSound, songRowMenuPlanner } from "./playlistSongMenus";
import { songCount } from "./TrackList";
import {
  ROW_FLAGS,
  nextViewportUpdate,
  viewportRowPlan,
  type PublishedViewport,
  type ViewportAnchor,
  type ViewportMode,
  type ViewportRow,
} from "./viewportDelta";

type Checks<T> = Pick<ListSelection<T>, "selecting" | "isChecked" | "toggle">;

/** A command from a row: a tap, swipe, drop, menu row (with its plan) or a hold without one. */
interface Command {
  readonly id: number;
  readonly action: string;
  readonly scope: string;
  readonly gesture: number;
  readonly atMs: number;
  readonly from?: number;
  readonly to?: number;
  readonly targetId?: number;
  readonly item?: string;
  readonly revision?: number;
}

type NativeProps = ViewProps & {
  source: string;
  timing: boolean;
  onCommand: (event: { nativeEvent: Command }) => void;
  onTiming: (event: {
    nativeEvent: {
      /** A publish applied (#2252): its revision, and what it cost each side of the bridge. */
      publish?: number;
      decodeMs?: number;
      diffMs?: number;
      applyMs?: number;
      rows?: number;
      phase?: string;
      atMs?: number;
      gesture: number;
      inputMs: number;
      readyMs: number;
      drawMs?: number;
    };
  }) => void;
  onAnchor: (event: { nativeEvent: ViewportAnchor }) => void;
  onOffset: (event: { nativeEvent: { offset: number } }) => void;
  onScrollState: (event: { nativeEvent: { state: NativeScrollState } }) => void;
  onNeedMenus: (event: { nativeEvent: { first: number; last: number; scope: string } }) => void;
  onMenuOpen: (event: { nativeEvent: { id: number } }) => void;
  ref?: Ref<NativeHandle>;
};

interface NativeHandle {
  scrollToOffset: (offset: number, animated: boolean) => Promise<void>;
  scrollToFoot: (animated: boolean) => Promise<void>;
}

/** What a screen can ask of its native list: Go Up, Go to Suggestions, where it is. */
export interface ViewportHandle extends NativeHandle {
  /** The offset (dp) the list last reported. */
  readonly offset: () => number;
}

const NativeViewport = requireNativeView<NativeProps>("WaveNative", "PlaylistViewportView");

let nextSource = 0;
// Where each list was, by its screen: a list opened again restores it (not across Find).
const anchors = new Map<string, ViewportAnchor>();
const keepAnchor = (key: string, anchor: ViewportAnchor) => {
  anchors.delete(key);
  anchors.set(key, anchor);
  if (anchors.size > 64) anchors.delete(anchors.keys().next().value!);
};

const SLOT = { position: "absolute", top: 0, left: 0, right: 0 } as const;

/** The list's theme and hold delay, as its mode carries them. */
function useModeBase() {
  const delay = useLongPressDelayMs();
  const [surface, ink, secondary, highlight, danger, hairline, scrim] = useThemeColor([
    "surface",
    "foreground",
    "secondary",
    "highlight",
    "destructive",
    "separator",
    "scrim",
  ]);
  const { strings } = useLocalisation();
  return useMemo(
    () => ({
      delay,
      moveUp: strings.playlists.moveUp,
      moveDown: strings.playlists.moveDown,
      ink: processColor(ink) as number,
      secondary: processColor(secondary) as number,
      highlight: processColor(highlight) as number,
      danger: processColor(danger) as number,
      surface: processColor(surface) as number,
      hairline: processColor(hairline) as number,
      scrim: processColor(scrim) as number,
    }),
    [delay, strings, ink, secondary, highlight, danger, surface, hairline, scrim],
  );
}

/**
 * One native list (#2252): [rows] in their order, published as deltas off the UI thread to a
 * native dataset ([nextViewportUpdate]), [head] and [foot] carried as its first and last cells.
 * Commands come back checked against what was published: the scope they name, a newer gesture,
 * and for a menu row, the plan its hold showed (Core's `acceptsNativeMenuCommand`).
 */
function Viewport({
  rows,
  mode,
  checked,
  restoreKey,
  head,
  foot,
  dispatch,
  onNeedMenus,
  onMenuOpen,
  onOffset,
  onScrollState,
  handle,
}: {
  rows: readonly ViewportRow[];
  mode: ViewportMode;
  checked: readonly number[] | null;
  restoreKey: string;
  head?: ReactNode;
  foot?: ReactNode;
  dispatch: (command: Command, published: PublishedViewport) => void;
  onNeedMenus?: ((first: number, last: number) => void) | undefined;
  /** Row [id]'s native menu opened. */
  onMenuOpen?: ((id: number) => void) | undefined;
  onOffset?: ((offset: number) => void) | undefined;
  onScrollState?: ((state: NativeScrollState) => void) | undefined;
  handle?: Ref<ViewportHandle> | undefined;
}) {
  const [source] = useState(() => "playlist-viewport-" + ++nextSource);
  const [session, setSession] = useState(() => String(++nextSource));
  const account = waveAccountNow();
  const published = useRef<PublishedViewport | undefined>(undefined);
  const last = useRef(0);
  const offset = useRef(0);
  const native = useRef<NativeHandle>(null);
  const latest = useRef({ dispatch, onNeedMenus, onMenuOpen, onOffset, onScrollState });
  useLayoutEffect(() => {
    latest.current = { dispatch, onNeedMenus, onMenuOpen, onOffset, onScrollState };
  });
  useEffect(() => {
    const sub = WaveAccount.addListener("onSessionChanged", () => setSession(String(++nextSource)));
    return () => sub.remove();
  }, []);
  useLayoutEffect(() => {
    const first = published.current === undefined;
    const started = PERF_ENABLED ? performance.now() : 0;
    const { update, published: next } = nextViewportUpdate(published.current, {
      session,
      rows,
      mode,
      checked,
      restore: first && !mode.finding ? anchors.get(restoreKey) : null,
    });
    published.current = next;
    if (update === null) return;
    const dispatched = PERF_ENABLED ? performance.now() : 0;
    void WaveNative.publishPlaylistViewport(source, update);
    if (PERF_ENABLED) {
      const dispatchMs = performance.now() - dispatched;
      perfMark(
        "playlists.publish",
        JSON.stringify({
          source,
          revision: update.revision,
          rows: update.rows?.ids.length ?? 0,
          shown: next.order.length,
          // The typed columns don't travel as JSON. Measure its equivalent only in a size audit.
          jsonBytes: PERF_PAYLOAD_BYTES
            ? new TextEncoder().encode(JSON.stringify(update)).byteLength
            : undefined,
          deltaMs: dispatched - started,
          dispatchMs,
        }),
      );
    }
  }, [source, session, rows, mode, checked, restoreKey]);
  useEffect(() => () => WaveNative.releasePlaylistViewport(source), [source]);
  useImperativeHandle(
    handle,
    () => ({
      scrollToOffset: (to, animated) =>
        native.current?.scrollToOffset(to, animated) ?? Promise.resolve(),
      scrollToFoot: (animated) => native.current?.scrollToFoot(animated) ?? Promise.resolve(),
      offset: () => offset.current,
    }),
    [],
  );
  return (
    <NativeViewport
      ref={native}
      timing={PERF_ENABLED}
      source={source}
      style={{ flex: 1 }}
      onCommand={({ nativeEvent: event }) => {
        const shown = published.current;
        if (
          shown === undefined ||
          event.scope !== shown.scope ||
          account !== waveAccountNow() ||
          !Number.isSafeInteger(event.gesture) ||
          event.gesture <= last.current
        )
          return;
        if (
          event.item !== undefined &&
          !acceptsNativeMenuCommand(viewportRowPlan(shown, event.id), last.current, {
            item: event.item,
            revision: event.revision ?? -1,
            action: event.action,
            gesture: event.gesture,
          })
        )
          return;
        last.current = event.gesture;
        latest.current.dispatch(event, shown);
      }}
      onAnchor={({ nativeEvent }) => {
        if (published.current?.mode.finding !== true) keepAnchor(restoreKey, nativeEvent);
      }}
      onOffset={({ nativeEvent }) => {
        offset.current = nativeEvent.offset;
        latest.current.onOffset?.(nativeEvent.offset);
      }}
      onScrollState={({ nativeEvent }) => latest.current.onScrollState?.(nativeEvent.state)}
      onNeedMenus={({ nativeEvent }) => {
        if (nativeEvent.scope === published.current?.scope)
          latest.current.onNeedMenus?.(nativeEvent.first, nativeEvent.last);
      }}
      onMenuOpen={({ nativeEvent }) => latest.current.onMenuOpen?.(nativeEvent.id)}
      onTiming={({ nativeEvent: e }) => {
        if (e.publish !== undefined) {
          // The list's side of a publish: converted and diffed off the UI thread, then applied.
          perfMark(
            "playlists.apply",
            JSON.stringify({
              source,
              revision: e.publish,
              rows: e.rows,
              decodeMs: e.decodeMs,
              diffMs: e.diffMs,
              applyMs: e.applyMs,
            }),
          );
          return;
        }
        if (e.phase !== undefined) {
          perfMark("menu." + e.phase, JSON.stringify({ gesture: e.gesture, atMs: e.atMs }));
          return;
        }
        perfMark(
          "interaction",
          JSON.stringify({
            kind: "longPressMenu",
            id: e.gesture,
            origin: "hold",
            inputMs: e.inputMs,
            contentMs: e.readyMs,
            drawMs: e.drawMs,
            outcome: e.drawMs === undefined ? "failed" : "settled",
          }),
        );
      }}
    >
      <View collapsable={false} style={SLOT}>
        {head}
      </View>
      <View collapsable={false} style={SLOT}>
        {foot}
      </View>
    </NativeViewport>
  );
}

const describe = (row: PlaylistRow) => playlistFindText(row.name);
const NO_FACTS = new Map();

/** The native list takes itself to what Find finds, and back. */
const KEEPS_ITS_PLACE = { offset: () => 0, scrollTo: () => {} };

/**
 * The Playlists list as one native list (#2252): every playlist, with its whole menu planned
 * ahead of any hold, its download line, and Find's field and the list's head as its first cell.
 */
export function PlaylistViewportExperiment({
  list,
  collaborations,
  header,
  lead,
  layout,
  onOpen,
  onSelect,
  selection,
}: {
  selection?: Checks<PlaylistRow>;
  header: ReactNode;
  lead: ReactNode;
  list: ShownPlaylists<PlaylistRow>;
  collaborations?: ReadonlyMap<number, { readonly unseen: boolean }>;
  layout: "list" | "grid";
  onOpen: (playlist: PlaylistRow) => void;
  onSelect: (playlist: PlaylistRow) => void;
}) {
  const { strings, language } = useLocalisation();
  const find = useFindInList(list.sorted, describe, KEEPS_ITS_PLACE);
  const finding = find.found !== null;
  const shown = finding ? find.shown : list.playlists;
  const pins = pinnedPlaylists.useValue();
  const selecting = selection?.selecting === true;
  const onlineCovers = useYtMusicEnabled();
  const here = useCurrentPath();
  const onlineLookups = useLyricsAndGenreLookupsEnabled();
  const owned = useCollaborations(true);
  const facts = usePlaylistsMenuFacts() ?? NO_FACTS;
  const lines = useListDownloadLines();
  const pause = useOwnerPause();
  const [menuRows] = useState(menuRowsCache);
  const context = useMemo(
    (): PlaylistMenuContext => ({
      here,
      language,
      strings,
      onlineLookups,
      ytMusic: onlineCovers,
      collaborations: owned,
      // Read as the lines change: they change as the journal does.
      onItsWay: (group) => lines !== undefined && downloadGroupControlsNow(group) !== null,
      paused: new Set(pause.groups),
      pinned: pins,
    }),
    [here, language, strings, onlineLookups, onlineCovers, owned, lines, pause, pins],
  );
  const rows = useMemo(
    () =>
      shown.map(({ id, name, trackCount, thumbPaths, ...playlist }): ViewportRow => {
        const shared = collaborations?.get(id);
        const count = songCount(trackCount, strings);
        const download = lines.get(`playlist:${id}`)?.[language] ?? null;
        const detail =
          download ?? (shared ? strings.collaborativePage.libraryDetail(count) : count);
        return {
          id,
          title: name,
          detail: shared?.unseen ? "● " + detail : detail,
          description: [
            name,
            detail,
            ...(pins.includes(id) ? [strings.playlists.pinned] : []),
            ...(shared?.unseen ? [strings.collaborativePage.changed] : []),
          ].join(", "),
          trailing: "",
          covers: thumbPaths.filter((path) => onlineCovers || !/^https?:/i.test(path)).slice(0, 4),
          flags: ROW_FLAGS.checkable,
          progress: -1,
          left: null,
          right: null,
          menu: menuRows(
            playlistRowMenuEntries(
              { id, name, trackCount, thumbPaths, ...playlist },
              facts.get(id),
              context,
            ),
            language,
          ),
        };
      }),
    [shown, strings, language, onlineCovers, collaborations, lines, facts, context, menuRows, pins],
  );
  const base = useModeBase();
  const mode = useMemo(
    (): ViewportMode => ({
      ...base,
      menuPrefix: "playlist",
      grid: layout === "grid",
      finding,
      query: find.query,
      reorderable: true,
      initialOffset: find.initialOffset,
      marks: [],
    }),
    [base, layout, finding, find.query, find.initialOffset],
  );
  const checked = useMemo(
    () => (selecting ? shown.filter((row) => selection.isChecked(row)).map((row) => row.id) : null),
    [selecting, shown, selection],
  );
  const byId = useMemo(() => new Map(shown.map((playlist) => [playlist.id, playlist])), [shown]);
  return (
    <FindFrame find={find} of="playlists">
      <Viewport
        rows={rows}
        mode={mode}
        checked={checked}
        restoreKey="playlists"
        onMenuOpen={(id) => {
          if (byId.has(id)) preparePlaylistTimeline(id);
        }}
        head={<FindHead find={find} header={header} lead={lead} of="playlists" />}
        dispatch={(command) => {
          if (command.action === "move") {
            if (!finding && !selecting)
              applyDrop(
                command,
                shown,
                (row) => row.id,
                (from, to) => moveShownPlaylist(list, from, to),
              );
            return;
          }
          const playlist = byId.get(command.id);
          if (playlist === undefined) return;
          if (selecting) {
            if (command.action === "open") selection?.toggle(playlist);
            return;
          }
          perfMark(
            "playlist.command",
            JSON.stringify({ gesture: command.gesture, atMs: command.atMs }),
          );
          if (command.action === "moveUp" || command.action === "moveDown") {
            const from = shown.indexOf(playlist);
            const to = from + (command.action === "moveUp" ? -1 : 1);
            if (!finding && from >= 0 && to >= 0 && to < shown.length)
              moveShownPlaylist(list, from, to);
          } else if (command.action === "open") onOpen(playlist);
          else if (command.action !== "hold")
            runPlaylistRowMenu(playlist, command.action, context, () => onSelect(playlist));
        }}
      />
    </FindFrame>
  );
}

/** A drop names both rows: it moves only if both are still where the native list saw them. */
function applyDrop<T>(
  event: Command,
  rows: readonly T[],
  id: (row: T) => number,
  move: (from: number, to: number) => void,
) {
  const { from, to } = event;
  if (
    from === undefined ||
    to === undefined ||
    from === to ||
    !Number.isInteger(from) ||
    !Number.isInteger(to)
  )
    return;
  const source = rows[from],
    target = rows[to];
  if (
    source !== undefined &&
    target !== undefined &&
    id(source) === event.id &&
    id(target) === event.targetId
  )
    move(from, to);
}

/**
 * A playlist's songs as one native list (#2252): its head (title, Find, Add Songs) first, its
 * rows, and Recommendations last, all in one vertical RecyclerView. Every row's menu is planned
 * ahead of any hold from what is in memory, as its React menu would open (`songRowMenuPlanner`:
 * each distinct plan once), so a hold on any row opens the native host with no JS between; only
 * a row with no native menu (an unavailable entry) opens the React menu.
 */
export function PlaylistDetailViewport({
  items,
  entryOf,
  menuTargetOf,
  onSongSwipe,
  onSongRemove,
  query,
  finding,
  reorderable,
  onAction,
  onMove,
  selection,
  head,
  foot,
  restoreKey,
  initialOffset = 0,
  minHeight,
  marks,
  onOffset,
  onScrollState,
  handle,
}: {
  onMove?: (from: number, to: number) => void;
  selection?: Checks<PlaylistEntryRow>;
  items: readonly PlaylistEntryRow[];
  entryOf?: (item: PlaylistEntryRow) => SongListEntry;
  /** What a row's menu acts on (its song in its place); null: the row has no native menu. */
  menuTargetOf?: (item: PlaylistEntryRow) => ActionItems | null;
  onSongSwipe?: (item: PlaylistEntryRow, action: RowMenuAction) => void;
  onSongRemove?: (item: PlaylistEntryRow) => Promise<boolean> | undefined;
  query?: string;
  finding: boolean;
  reorderable: boolean;
  onAction: (item: PlaylistEntryRow, action: string) => void;
  head?: ReactNode;
  foot?: ReactNode;
  restoreKey?: string;
  initialOffset?: number;
  /** Find's least content height (dp), so its field can scroll away; none when pinned. */
  minHeight?: number | undefined;
  marks?: readonly number[];
  onOffset?: (offset: number) => void;
  /** Hears a finger take the list, let it go, and the list rest. */
  onScrollState?: (state: NativeScrollState) => void;
  handle?: Ref<ViewportHandle>;
}) {
  const playing = useCurrentPlayingIds();
  const favorites = useFavoriteIds();
  const pending = useFavoriteWithoutFileVideos();
  const downloads = useSongListDownloads();
  const ytMusic = useYtMusicEnabled();
  const offline = !useSightedStore(subscribeConnectivity, online);
  const unplayable = useSightedStore(
    unavailableStreamedVideos.subscribe,
    unavailableStreamedVideos.get,
  );
  const { language } = useLocalisation();
  const here = useCurrentPath();
  const { directionsOf, settings } = useRowDirections(ytMusic);
  const selecting = !!selection?.selecting;
  const disliked = useDislikedSongs();
  const find = useReadEachRender(knownLibraryFinder);
  const [planner] = useState(songRowMenuPlanner);
  const onlineLookups = useLyricsAndGenreLookupsEnabled();
  const gaps = useMenuSoundGaps(items, onlineLookups);
  // Every row's menu, planned ahead of any hold: each distinct plan once (Core's keys).
  const menus = useMemo(() => {
    const planned = new Map<number, readonly NativeMenuRow[] | null>();
    if (selecting) return planned;
    const context = {
      here,
      gaps,
      onlineLookups,
      language,
      ytMusic,
      pending,
      marks: { favorites, disliked },
      find,
      downloads,
    };
    for (const item of items)
      planned.set(item.itemId, planner(item, menuTargetOf?.(item) ?? null, context));
    return planned;
  }, [
    items,
    selecting,
    here,
    gaps,
    onlineLookups,
    language,
    ytMusic,
    pending,
    favorites,
    disliked,
    find,
    downloads,
    menuTargetOf,
    planner,
  ]);
  const page = useMemo(() => {
    const swipes = new Map<number, Map<string, RowMenuAction>>();
    const describeSwipe = (action: RowMenuAction | null) =>
      action === null ? null : { action, ...swipeActionLabels(action, language) };
    const snapshot = {
      playing,
      favorites,
      pending,
      download: (job: string) => ytDownloadStatus(downloads, job),
      ytMusic,
      offline,
      unplayable,
      language,
    };
    const rows = items.map((item): ViewportRow => {
      const source =
        item.source === "library"
          ? { kind: "library" as const, song: item.track }
          : item.source === "stream"
            ? { kind: "ytMusic" as const, song: item.song }
            : item.source === "unsearched"
              ? { kind: "unsearched" as const, song: item.song }
              : { kind: "unavailable" as const, song: item.song };
      const { state } = songRowState(
        {
          source,
          gated: true,
          facts: { missing: item.source === "library" && item.track.path === null },
        },
        String(item.itemId),
        snapshot,
      );
      const unreachable = item.source === "unsearched" && (!ytMusic || offline);
      const shown = nativeSongRowPresentation(
        item.itemId,
        source,
        unreachable ? { ...state, unavailable: true } : state,
      );
      const menu = menus.get(item.itemId) ?? null;
      const row: ViewportRow = {
        id: item.itemId,
        title: shown.title,
        detail: shown.detail,
        description: shown.description,
        trailing: shown.trailing ?? "",
        covers: shown.covers,
        flags:
          (shown.playing ? ROW_FLAGS.playing : 0) |
          (shown.starred ? ROW_FLAGS.starred : 0) |
          (shown.downloaded ? ROW_FLAGS.downloaded : 0) |
          (shown.explicit ? ROW_FLAGS.explicit : 0) |
          (shown.dimmed ? ROW_FLAGS.dimmed : 0) |
          (shown.checkable ? ROW_FLAGS.checkable : 0),
        progress:
          shown.progress === null || shown.progress === undefined
            ? -1
            : Math.round(shown.progress * 100),
        left: null,
        right: null,
        menu,
      };
      if (!onSongSwipe || selecting || shown.disabled || state.unavailable || unreachable)
        return row;
      const directions = directionsOf(entryOf?.(item) ?? { source }, state.starred === true, state);
      const allowed = new Map<string, RowMenuAction>();
      for (const side of ["left", "right"] as const) {
        const action = directions[side];
        if (action !== null) allowed.set(side + ":" + action, action);
      }
      swipes.set(item.itemId, allowed);
      return {
        ...row,
        left: describeSwipe(directions.left),
        right: describeSwipe(directions.right),
      };
    });
    return { rows, swipes };
  }, [
    items,
    playing,
    favorites,
    pending,
    downloads,
    ytMusic,
    offline,
    unplayable,
    language,
    directionsOf,
    entryOf,
    onSongSwipe,
    selecting,
    menus,
  ]);
  const base = useModeBase();
  const mode = useMemo(
    (): ViewportMode => ({
      ...base,
      menuPrefix: "song",
      grid: false,
      finding,
      query: query ?? "",
      reorderable: reorderable && !finding,
      initialOffset,
      marks: marks ?? [],
      minHeight: minHeight ?? 0,
    }),
    [base, finding, query, reorderable, initialOffset, marks, minHeight],
  );
  const checked = useMemo(
    () =>
      selection?.selecting ? items.filter(selection.isChecked).map((item) => item.itemId) : null,
    [selection, items],
  );
  const byId = useMemo(() => new Map(items.map((item) => [item.itemId, item])), [items]);
  return (
    <Viewport
      rows={page.rows}
      mode={mode}
      checked={checked}
      restoreKey={restoreKey ?? "playlist"}
      head={head}
      foot={foot}
      handle={handle}
      onOffset={onOffset}
      onScrollState={onScrollState}
      onMenuOpen={(id) => {
        const item = byId.get(id);
        const target = item === undefined ? null : (menuTargetOf?.(item) ?? null);
        if (target !== null) prepareItemDetails(target);
      }}
      dispatch={(event) => {
        if (event.action === "move") {
          if (onMove && reorderable && !finding && !selection?.selecting)
            applyDrop(event, items, (item) => item.itemId, onMove);
          return;
        }
        const item = byId.get(event.id);
        if (!item) return;
        if (selection?.selecting) {
          if (event.action === "open" && item.source !== "unavailable") selection.toggle(item);
          return;
        }
        if (event.action.startsWith("left:") || event.action.startsWith("right:")) {
          const now = swipeSettingsNow();
          const side = event.action.startsWith("left:") ? "left" : "right";
          if (!now.enabled || now[side] !== settings[side]) return;
          const action = page.swipes.get(item.itemId)?.get(event.action);
          if (
            !action ||
            ((item.source === "stream" || item.source === "unsearched") &&
              (!ytMusicEnabled() ||
                !online() ||
                (item.source === "stream" &&
                  unavailableStreamedVideos.get().has(item.song.videoId))))
          )
            return;
          if (action === "removeFromPlaylist") void onSongRemove?.(item);
          else onSongSwipe?.(item, action);
          return;
        }
        if (event.action === "select" && item.source === "unavailable") return;
        if ((event.action === "moveUp" || event.action === "moveDown") && (finding || !reorderable))
          return;
        if (
          event.action === "open" &&
          (item.source === "stream" || item.source === "unsearched") &&
          ytMusicEnabled() &&
          (!online() ||
            (item.source === "stream" && unavailableStreamedVideos.get().has(item.song.videoId)))
        )
          return;
        // A row with no native menu (an unavailable entry) opens the React one.
        if (event.action === "hold") return onAction(item, "more");
        if (event.item !== undefined && event.action !== "moveUp" && event.action !== "moveDown") {
          const target = menuTargetOf?.(item) ?? null;
          if (target === null) return;
          if (event.action === "select") return onAction(item, "select");
          const onSelect = () => onAction(item, "select");
          // Planned again from the state at the tap (#1643): the entry runs as planned now, by
          // the menu its React row opens (a streamed song's is `openYtSongActions`').
          const [only] = target.kind === "track" ? target.items : [];
          const missingSound = rowMissingSound(item, gaps, onlineLookups);
          const entries =
            item.source === "stream"
              ? ytSongMenuChoices(
                  item.song,
                  { playlistItem: only?.playlistItem, onSelect },
                  missingSound,
                )
              : songMenuActions(target, { finish: () => {}, onSelect }, missingSound);
          entries.find((entry) => entry.action === event.action)?.onPress();
          return;
        }
        onAction(item, event.action);
      }}
    />
  );
}
