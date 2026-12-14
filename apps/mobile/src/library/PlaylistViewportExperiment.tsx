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

let nextScope = 0;
const describe = (row: PlaylistRow) => playlistFindText(row.name);

type NativeProps = ViewProps & {
  rows: string;
  layout: "list" | "grid";
  onCommand: (event: {
    nativeEvent: { id: number; action: string; scope: string; gesture: number; atMs: number };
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
}: {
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
  const onlineCovers = useYtMusicEnabled();
  const rows = useMemo(
    () =>
      JSON.stringify(
        shown.map(({ id, name, trackCount, thumbPaths }) => ({
          covers: thumbPaths.filter((path) => onlineCovers || !/^https?:/i.test(path)).slice(0, 4),
          id,
          title: name,
          detail: songCount(trackCount, strings),
        })),
      ),
    [shown, strings, onlineCovers],
  );
  const byId = useMemo(() => new Map(shown.map((playlist) => [playlist.id, playlist])), [shown]);
  return (
    <FindFrame find={find} of="playlists">
      <FindHead find={find} header={header} lead={lead} of="playlists" />
      <Viewport
        rows={rows}
        layout={layout}
        finding={find.found !== null}
        reorderable={find.found === null}
        dispatch={(nativeEvent) => {
          const playlist = byId.get(nativeEvent.id);
          if (playlist === undefined) return;
          perfMark(
            "playlist.command",
            JSON.stringify({ gesture: nativeEvent.gesture, atMs: nativeEvent.atMs }),
          );
          if (
            (nativeEvent.action === "moveUp" || nativeEvent.action === "moveDown") &&
            find.found === null
          ) {
            const from = shown.indexOf(playlist);
            if (from >= 0)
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

export function PlaylistDetailViewport({
  items,
  finding,
  reorderable,
  onAction,
}: {
  items: readonly PlaylistEntryRow[];
  finding: boolean;
  reorderable: boolean;
  onAction: (item: PlaylistEntryRow, action: string) => void;
}) {
  const byId = useMemo(() => new Map(items.map((item) => [item.itemId, item])), [items]);
  const rows = useMemo(
    () =>
      JSON.stringify(
        items.flatMap((item) =>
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
    [items],
  );
  return (
    <Viewport
      rows={rows}
      layout="list"
      finding={finding}
      reorderable={reorderable}
      dispatch={(event) => {
        const item = byId.get(event.id);
        if (item && item.source === "library") onAction(item, event.action);
      }}
    />
  );
}

function Viewport({
  rows,
  layout,
  finding,
  reorderable,
  dispatch,
}: {
  rows: string;
  layout: "list" | "grid";
  finding: boolean;
  reorderable: boolean;
  dispatch: (event: Parameters<NativeProps["onCommand"]>[0]["nativeEvent"]) => void;
}) {
  const { strings } = useLocalisation();
  const holdDelayMs = useLongPressDelayMs();
  const [surface, ink, secondary] = useThemeColor(["surface", "foreground", "secondary"]);
  const account = waveAccountNow();
  const [scope, setScope] = useState(() => String(++nextScope));
  const last = useRef(0);
  useEffect(() => {
    const sub = WaveAccount.addListener("onSessionChanged", () => setScope(String(++nextScope)));
    return () => sub.remove();
  }, []);

  return (
    <NativeViewport
      rows={rows}
      layout={layout}
      menu={JSON.stringify({
        scope,
        delay: holdDelayMs,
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
