import type { PlaylistEntryRow, PlaylistRow } from "@wave/client";
import { requireNativeView } from "expo";
import { useMemo, useRef, useState, useEffect, useLayoutEffect } from "react";
import { processColor, type ViewProps } from "react-native";
import { useThemeColor } from "@/theme/useThemeColor";
import { WaveAccount } from "@/native/waveAccount";
import { waveAccountNow } from "@/sync/waveSignedIn";
import { perfMark } from "@/perf/perf";
import { swipeSettingsNow } from "@/settings/swipeActions";
import { useRowDirections } from "@/songs/useRowDirections";
import type { SongListEntry } from "@/songs/songListSources";
import {
  playlistFindText,
  ytDownloadStatus,
  swipeActionLabels,
  type RowMenuAction,
} from "@wave/core";
import { FindFrame, FindHead, useFindInList } from "./FindInPlaylist";
import { moveShownPlaylist } from "./playlistOrder";
import type { ReactNode } from "react";
import { useLocalisation } from "@/localisation/localisation";
import { songCount } from "./TrackList";
import { useFavoriteIds, useFavoriteWithoutFileVideos } from "@/library/favorites";
import { useCurrentPlayingIds } from "@/playback/hooks";
import { unavailableStreamedVideos } from "@/playback/PlayHistory";
import { online, subscribeConnectivity } from "@/native/waveNative";
import { useSightedStore } from "@/lib/screenSight";
import { useSongListDownloads } from "@/ytmusic/YtDownloads";
import { nativeSongRowPresentation } from "@/songs/songListModel";
import { songRowState } from "@/songs/songRowState";
import { useYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";
import { useLongPressDelayMs } from "@/settings/longPressDelay";

import type { ListSelection } from "@/selection/useListSelection";
type Checks<T> = Pick<ListSelection<T>, "selecting" | "isChecked" | "toggle">;

let nextScope = 0;
const PAGE = 128;
type Anchor = { first: number; anchorId: number; offset: number };
// Do not keep an evicted list alive or apply its position to a different ordering.
const anchors = new WeakMap<readonly unknown[], Anchor>();
function useWindow<T>(
  source: readonly T[],
  finding: boolean,
  selecting: boolean,
  id: (item: T) => number,
) {
  const [restore] = useState(() => (finding ? undefined : anchors.get(source)));
  const [offset, setOffset] = useState(() => Math.max(0, (restore?.first ?? 0) - 32));
  const [filtered, setFiltered] = useState(0);
  const start = Math.max(0, Math.min(finding ? filtered : offset, source.length - PAGE));
  const visible = useMemo(() => source.slice(start, start + PAGE), [source, start]);
  const [previous, setPrevious] = useState({ source, finding, selecting, revision: 1 });
  const changed =
    previous.source !== source || previous.finding !== finding || previous.selecting !== selecting;
  const revision = changed ? previous.revision + 1 : previous.revision;
  if (changed) {
    setPrevious({ source, finding, selecting, revision });
    if (finding && previous.source !== source) setFiltered(0);
  }
  return {
    visible,
    start,
    total: source.length,
    revision,
    restore,
    save: ({ first, anchorId, offset: pixelOffset }: Anchor) => {
      const row = source[first];
      if (!finding && row !== undefined && id(row) === anchorId && Number.isInteger(pixelOffset))
        anchors.set(source, { first, anchorId, offset: pixelOffset });
    },
    request: finding ? setFiltered : setOffset,
  };
}
type WindowProps = Pick<
  ReturnType<typeof useWindow>,
  "start" | "total" | "revision" | "request" | "restore" | "save"
>;
const describe = (row: PlaylistRow) => playlistFindText(row.name);

type NativeProps = ViewProps & {
  rows: string;
  onRange: (event: {
    nativeEvent: { first: number; scope: string; anchorId?: number; offset?: number };
  }) => void;
  layout: "list" | "grid";
  onCommand: (event: {
    nativeEvent: {
      id: number;
      action: string;
      scope: string;
      gesture: number;
      atMs: number;
      from?: number;
      to?: number;
      targetId?: number;
    };
  }) => void;
  menu: string;
  onTiming: (event: {
    nativeEvent: { gesture: number; inputMs: number; readyMs: number; drawMs?: number };
  }) => void;
};

const NativeViewport = requireNativeView<NativeProps>("WaveNative", "PlaylistViewportView");

/** Internal candidate only: row snapshots are bounded natively and ordered by the existing Core sort. */
export function PlaylistViewportExperiment({
  playlists,
  collaborations,
  header,
  lead,
  layout,
  onOpen,
  onHold,
  onSelect,
  selection,
}: {
  selection?: Checks<PlaylistRow>;
  header: ReactNode;
  lead: ReactNode;
  playlists: readonly PlaylistRow[];
  collaborations?: ReadonlyMap<number, { readonly unseen: boolean }>;
  layout: "list" | "grid";
  onOpen: (playlist: PlaylistRow) => void;
  onSelect: (playlist: PlaylistRow) => void;
  onHold: (playlist: PlaylistRow) => void;
}) {
  const { strings } = useLocalisation();
  // Android saves the exact anchor with its pixel offset on entry to Find.
  const find = useFindInList(
    playlists,
    describe,
    () => 0,
    () => {},
  );
  const shown = find.shown;
  const window = useWindow(shown, find.found !== null, !!selection?.selecting, (row) => row.id);
  const visible = window.visible;
  const onlineCovers = useYtMusicEnabled();
  const rows = useMemo(
    () =>
      JSON.stringify(
        visible.map(({ id, name, trackCount, thumbPaths }) => {
          const shared = collaborations?.get(id);
          const count = songCount(trackCount, strings);
          const detail = shared ? strings.collaborativePage.libraryDetail(count) : count;
          return {
            covers: thumbPaths
              .filter((path) => onlineCovers || !/^https?:/i.test(path))
              .slice(0, 4),
            id,
            title: name,
            detail: shared?.unseen ? "\u25cf " + detail : detail,
            description: shared?.unseen
              ? [name, detail, strings.collaborativePage.changed].join(", ")
              : undefined,
          };
        }),
      ),
    [visible, strings, onlineCovers, collaborations],
  );
  const byId = useMemo(
    () => new Map(visible.map((playlist) => [playlist.id, playlist])),
    [visible],
  );
  return (
    <FindFrame find={find} of="playlists">
      <FindHead find={find} header={header} lead={lead} of="playlists" />
      <Viewport
        window={window}
        rows={rows}
        layout={layout}
        query={find.query}
        finding={find.found !== null}
        checked={
          selection?.selecting ? visible.filter(selection.isChecked).map((row) => row.id) : null
        }
        reorderable={find.found === null && !selection?.selecting}
        dispatch={(nativeEvent) => {
          if (nativeEvent.action === "move") {
            if (find.found === null && !selection?.selecting) {
              applyDrop(
                nativeEvent,
                shown,
                (row) => row.id,
                (from, to) =>
                  moveShownPlaylist(
                    shown.map((row) => row.id),
                    from,
                    to,
                  ),
              );
            }
            return;
          }
          const playlist = byId.get(nativeEvent.id);
          if (playlist === undefined) return;
          if (selection?.selecting) {
            if (nativeEvent.action === "open") selection.toggle(playlist);
            return;
          }
          perfMark(
            "playlist.command",
            JSON.stringify({ gesture: nativeEvent.gesture, atMs: nativeEvent.atMs }),
          );
          if (
            (nativeEvent.action === "moveUp" || nativeEvent.action === "moveDown") &&
            find.found === null
          ) {
            const from = shown.indexOf(playlist);
            if (from >= 0 && (nativeEvent.action === "moveUp" ? from > 0 : from < shown.length - 1))
              moveShownPlaylist(
                shown.map((row) => row.id),
                from,
                from + (nativeEvent.action === "moveUp" ? -1 : 1),
              );
          } else if (nativeEvent.action === "select") onSelect(playlist);
          else if (nativeEvent.action === "open") onOpen(playlist);
          else if (nativeEvent.action === "more") onHold(playlist);
        }}
      />
    </FindFrame>
  );
}

/** A drag can cross snapshot pages. Validate both ends against the original order. */
function applyDrop<T>(
  event: Parameters<NativeProps["onCommand"]>[0]["nativeEvent"],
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

export function PlaylistDetailViewport({
  items,
  entryOf,
  onSongSwipe,
  onSongRemove,
  query,
  finding,
  reorderable,
  onAction,
  onMove,
  selection,
}: {
  onMove?: (from: number, to: number) => void;
  selection?: Checks<PlaylistEntryRow>;
  items: readonly PlaylistEntryRow[];
  entryOf?: (item: PlaylistEntryRow) => SongListEntry;
  onSongSwipe?: (item: PlaylistEntryRow, action: RowMenuAction) => void;
  onSongRemove?: (item: PlaylistEntryRow) => void;
  query?: string;
  finding: boolean;
  reorderable: boolean;
  onAction: (item: PlaylistEntryRow, action: string) => void;
}) {
  const window = useWindow(items, finding, !!selection?.selecting, (row) => row.itemId);
  const visible = window.visible;
  const byId = useMemo(() => new Map(visible.map((item) => [item.itemId, item])), [visible]);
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
  const { directionsOf, settings } = useRowDirections(ytMusic);
  const selecting = !!selection?.selecting;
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
    const rows = JSON.stringify(
      visible.map((item) => {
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
        const row = nativeSongRowPresentation(
          item.itemId,
          source,
          item.source === "unsearched" && (!ytMusic || offline)
            ? { ...state, unavailable: true }
            : state,
        );
        if (
          !onSongSwipe ||
          selecting ||
          row.disabled ||
          state.unavailable ||
          (item.source === "unsearched" && (!ytMusic || offline))
        )
          return row;
        const directions = directionsOf(
          entryOf?.(item) ?? { source },
          state.starred === true,
          state,
        );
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
      }),
    );
    return { rows, swipes };
  }, [
    visible,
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
  ]);
  return (
    <Viewport
      window={window}
      rows={page.rows}
      layout="list"
      query={query}
      finding={finding}
      checked={
        selection?.selecting ? visible.filter(selection.isChecked).map((item) => item.itemId) : null
      }
      reorderable={reorderable && !finding && !selection?.selecting}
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
          if (action === "removeFromPlaylist") onSongRemove?.(item);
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
        onAction(item, event.action);
      }}
    />
  );
}

function Viewport({
  rows,
  window,
  layout,
  query,
  finding,
  reorderable,
  dispatch,
  checked,
}: {
  checked: readonly number[] | null;
  rows: string;
  window: WindowProps;
  query?: string | undefined;
  layout: "list" | "grid";
  finding: boolean;
  reorderable: boolean;
  dispatch: (event: Parameters<NativeProps["onCommand"]>[0]["nativeEvent"]) => void;
}) {
  const { strings } = useLocalisation();
  const holdDelayMs = useLongPressDelayMs();
  const [surface, ink, secondary, highlight, danger] = useThemeColor([
    "surface",
    "foreground",
    "secondary",
    "highlight",
    "destructive",
  ]);
  const account = waveAccountNow();
  const [session, setScope] = useState(() => String(++nextScope));
  const scope = session + "/" + window.revision;
  const last = useRef(0);
  const page = scope + "/" + window.start;
  const current = useRef("");
  const latestDispatch = useRef(dispatch);
  useLayoutEffect(() => {
    latestDispatch.current = dispatch;
  }, [dispatch]);
  useLayoutEffect(() => {
    current.current = page;
    return () => {
      current.current = "";
    };
  }, [page]);
  useEffect(() => {
    const sub = WaveAccount.addListener("onSessionChanged", () => setScope(String(++nextScope)));
    return () => sub.remove();
  }, []);

  return (
    <NativeViewport
      rows={`{"start":${window.start},"total":${window.total},"scope":"${scope}","restore":${JSON.stringify(window.restore ?? null)},"items":${rows}}`}
      onRange={({ nativeEvent }) => {
        if (nativeEvent.scope !== scope || page !== current.current || account !== waveAccountNow())
          return;
        const { first, anchorId, offset } = nativeEvent;
        if (anchorId !== undefined && offset !== undefined)
          window.save({ first, anchorId, offset });
        else window.request(Math.max(0, first - 32));
      }}
      layout={layout}
      menu={JSON.stringify({
        scope,
        delay: holdDelayMs,
        query,
        highlight: processColor(highlight),
        danger: processColor(danger),
        checked,
        finding,
        reorderable,
        moveUp: strings.playlists.moveUp,
        moveDown: strings.playlists.moveDown,
        surface: processColor(surface),
        ink: processColor(ink),
        secondary: processColor(secondary),
        actions: {
          select: strings.itemActions.labels.select,
          more: strings.settings.more,
          cancel: strings.playlists.cancel,
        },
      })}
      onTiming={({ nativeEvent: e }) =>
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
        )
      }
      style={{ flex: 1 }}
      onCommand={({ nativeEvent }) => {
        if (
          nativeEvent.scope !== scope ||
          page !== current.current ||
          account !== waveAccountNow() ||
          nativeEvent.gesture <= last.current
        )
          return;
        last.current = nativeEvent.gesture;
        latestDispatch.current(nativeEvent);
      }}
    />
  );
}
