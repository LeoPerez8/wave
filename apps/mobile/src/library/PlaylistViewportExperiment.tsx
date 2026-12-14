import type { PlaylistEntryRow, PlaylistRow } from "@wave/client";
import { requireNativeView } from "expo";
import { useMemo, useRef, useState, useEffect } from "react";
import { processColor, type ViewProps } from "react-native";
import { useThemeColor } from "@/theme/useThemeColor";
import { WaveAccount } from "@/native/waveAccount";
import { waveAccountNow } from "@/sync/waveSignedIn";
import { perfMark } from "@/perf/perf";
import { playlistFindText } from "@wave/core";
import { FindFrame, FindHead, useFindInList } from "./FindInPlaylist";
import { moveShownPlaylist } from "./playlistOrder";
import type { ReactNode } from "react";
import { useLocalisation } from "@/localisation/localisation";
import { songCount } from "./TrackList";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useLongPressDelayMs } from "@/settings/longPressDelay";

import type { ListSelection } from "@/selection/useListSelection";
type Checks<T> = Pick<ListSelection<T>, "selecting" | "isChecked" | "toggle">;

let nextScope = 0;
const PAGE = 128;
function useWindow<T>(source: readonly T[], finding: boolean, selecting: boolean) {
  const [offset, setOffset] = useState(0);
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
    request: finding ? setFiltered : setOffset,
  };
}
type WindowProps = Pick<ReturnType<typeof useWindow>, "start" | "total" | "revision" | "request">;
const describe = (row: PlaylistRow) => playlistFindText(row.name);

type NativeProps = ViewProps & {
  rows: string;
  onRange: (event: { nativeEvent: { first: number; scope: string } }) => void;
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
  const window = useWindow(shown, find.found !== null, !!selection?.selecting);
  const visible = window.visible;
  const onlineCovers = useYtMusicEnabled();
  const rows = useMemo(
    () =>
      JSON.stringify(
        visible.map(({ id, name, trackCount, thumbPaths }) => ({
          covers: thumbPaths.filter((path) => onlineCovers || !/^https?:/i.test(path)).slice(0, 4),
          id,
          title: name,
          detail: songCount(trackCount, strings),
        })),
      ),
    [visible, strings, onlineCovers],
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
  finding,
  reorderable,
  onAction,
  onMove,
  selection,
}: {
  onMove?: (from: number, to: number) => void;
  selection?: Checks<PlaylistEntryRow>;
  items: readonly PlaylistEntryRow[];
  finding: boolean;
  reorderable: boolean;
  onAction: (item: PlaylistEntryRow, action: string) => void;
}) {
  const window = useWindow(items, finding, !!selection?.selecting);
  const visible = window.visible;
  const byId = useMemo(() => new Map(visible.map((item) => [item.itemId, item])), [visible]);
  const rows = useMemo(
    () =>
      JSON.stringify(
        visible.flatMap((item) =>
          item.source === "library"
            ? [
                {
                  id: item.itemId,
                  title: item.track.title,
                  detail: item.track.artist,
                  covers: item.track.thumbPath ? [item.track.thumbPath] : [],
                },
              ]
            : [],
        ),
      ),
    [visible],
  );
  return (
    <Viewport
      window={window}
      rows={rows}
      layout="list"
      finding={finding}
      checked={
        selection?.selecting ? visible.filter(selection.isChecked).map((item) => item.itemId) : null
      }
      reorderable={reorderable && !selection?.selecting}
      dispatch={(event) => {
        if (event.action === "move") {
          if (onMove && reorderable && !finding && !selection?.selecting)
            applyDrop(event, items, (item) => item.itemId, onMove);
          return;
        }
        const item = byId.get(event.id);
        if (!item || item.source !== "library") return;
        if (selection?.selecting) {
          if (event.action === "open") selection.toggle(item);
        } else onAction(item, event.action);
      }}
    />
  );
}

function Viewport({
  rows,
  window,
  layout,
  finding,
  reorderable,
  dispatch,
  checked,
}: {
  checked: readonly number[] | null;
  rows: string;
  window: WindowProps;
  layout: "list" | "grid";
  finding: boolean;
  reorderable: boolean;
  dispatch: (event: Parameters<NativeProps["onCommand"]>[0]["nativeEvent"]) => void;
}) {
  const { strings } = useLocalisation();
  const holdDelayMs = useLongPressDelayMs();
  const [surface, ink, secondary] = useThemeColor(["surface", "foreground", "secondary"]);
  const account = waveAccountNow();
  const [session, setScope] = useState(() => String(++nextScope));
  const scope = session + "/" + window.revision;
  const last = useRef(0);
  useEffect(() => {
    const sub = WaveAccount.addListener("onSessionChanged", () => setScope(String(++nextScope)));
    return () => sub.remove();
  }, []);

  return (
    <NativeViewport
      rows={`{"start":${window.start},"total":${window.total},"scope":"${scope}","items":${rows}}`}
      onRange={({ nativeEvent }) => {
        if (nativeEvent.scope === scope) window.request(Math.max(0, nativeEvent.first - 32));
      }}
      layout={layout}
      menu={JSON.stringify({
        scope,
        delay: holdDelayMs,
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
          account !== waveAccountNow() ||
          nativeEvent.gesture <= last.current
        )
          return;
        last.current = nativeEvent.gesture;
        dispatch(nativeEvent);
      }}
    />
  );
}
