import type { PlaylistRow } from "@wave/client";
import { requireNativeView } from "expo";
import { useMemo, useRef, useState, useEffect } from "react";
import { processColor, type ViewProps } from "react-native";
import { useThemeColor } from "@/theme/useThemeColor";
import { WaveAccount } from "@/native/waveAccount";
import { waveAccountNow } from "@/sync/waveSignedIn";
import { perfMark } from "@/perf/perf";
let nextScope = 0;
import { useLocalisation } from "@/localisation/localisation";
import { songCount } from "./TrackList";
import { useLongPressDelayMs } from "@/settings/longPressDelay";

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
  layout,
  onOpen,
  onHold,
  onSelect,
}: {
  playlists: readonly PlaylistRow[];
  layout: "list" | "grid";
  onOpen: (playlist: PlaylistRow) => void;
  onSelect: (playlist: PlaylistRow) => void;
  onHold: (playlist: PlaylistRow) => void;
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
  const rows = useMemo(
    () =>
      JSON.stringify(
        playlists.map(({ id, name, trackCount }) => ({
          id,
          title: name,
          detail: songCount(trackCount, strings),
        })),
      ),
    [playlists, strings],
  );
  const byId = useMemo(
    () => new Map(playlists.map((playlist) => [playlist.id, playlist])),
    [playlists],
  );
  return (
    <NativeViewport
      rows={rows}
      layout={layout}
      menu={JSON.stringify({
        scope,
        delay: holdDelayMs,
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
        const playlist = byId.get(nativeEvent.id);
        if (playlist === undefined) return;
        perfMark(
          "playlist.command",
          JSON.stringify({ gesture: nativeEvent.gesture, atMs: nativeEvent.atMs }),
        );
        if (nativeEvent.action === "select") onSelect(playlist);
        else if (nativeEvent.action === "open") onOpen(playlist);
        else if (nativeEvent.action === "more") onHold(playlist);
      }}
    />
  );
}
