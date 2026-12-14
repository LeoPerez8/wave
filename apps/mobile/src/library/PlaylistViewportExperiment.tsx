import type { PlaylistRow } from "@wave/client";
import { requireNativeView } from "expo";
import { useMemo } from "react";
import type { ViewProps } from "react-native";
import { useLocalisation } from "@/localisation/localisation";
import { songCount } from "./TrackList";
import { useLongPressDelayMs } from "@/settings/longPressDelay";

type NativeProps = ViewProps & {
  rows: string;
  layout: "list" | "grid";
  onCommand: (event: { nativeEvent: { id: number; action: string } }) => void;
  holdDelayMs: number;
};

const NativeViewport = requireNativeView<NativeProps>("WaveNative", "PlaylistViewportView");

/** Internal candidate only: row snapshots are bounded natively and ordered by the existing Core sort. */
export function PlaylistViewportExperiment({
  playlists,
  layout,
  onOpen,
  onHold,
}: {
  playlists: readonly PlaylistRow[];
  layout: "list" | "grid";
  onOpen: (playlist: PlaylistRow) => void;
  onHold: (playlist: PlaylistRow) => void;
}) {
  const { strings } = useLocalisation();
  const holdDelayMs = useLongPressDelayMs();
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
      holdDelayMs={holdDelayMs}
      style={{ flex: 1 }}
      onCommand={({ nativeEvent }) => {
        const playlist = byId.get(nativeEvent.id);
        if (playlist === undefined) return;
        if (nativeEvent.action === "open") onOpen(playlist);
        else if (nativeEvent.action === "hold") onHold(playlist);
      }}
    />
  );
}
