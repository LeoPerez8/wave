import type { PlaylistRow, SongRow } from "@wave/client";
import { requireNativeView } from "expo";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { processColor, StyleSheet, View, type ViewProps } from "react-native";

import { useLocalisation } from "@/localisation/localisation";
import { WaveAccount } from "@/native/waveAccount";
import { perfMark } from "@/perf/perf";
import { openPlaylistActions } from "@/playback/ActionsMenu";
import { useItemActions } from "@/playback/itemActions";
import { useLongPressDelayMs } from "@/settings/longPressDelay";
import { waveAccountNow } from "@/sync/waveSignedIn";
import { useThemeColor } from "@/theme/useThemeColor";

interface Props extends ViewProps {
  descriptor: string;
  onCommand: (e: {
    nativeEvent: { action: string; gesture: number; binding: string; atMs: number };
  }) => void;
  onTiming: (e: {
    nativeEvent: {
      inputMs: number;
      readyMs: number;
      drawMs?: number;
      gesture: number;
      binding: string;
    };
  }) => void;
}
const NativeRow = requireNativeView<Props>("WaveNative", "PlaylistReferenceView");
let nextScope = 0;
const alreadyClosed = () => {};

/** The perf variant overlays a native gesture target on the existing artwork and text. */
export function PlaylistReferenceView({
  playlist,
  children,
  onSelect,
  onOpen,
  detail,
}: {
  playlist: PlaylistRow;
  children?: ReactNode;
  onSelect: () => void;
  onOpen: () => void;
  detail: string;
}) {
  const entries = useItemActions(
    { kind: "playlist", items: [playlist] },
    {
      surface: "menu",
      finish: alreadyClosed,
      onSelect,
      songsInSlot: true,
    },
  );

  return (
    <NativeActionTarget
      identity={"playlist:" + playlist.id}
      id={playlist.id}
      title={playlist.name}
      description={playlist.name + ", " + detail}
      entries={entries}
      onOpen={onOpen}
      onMore={() => openPlaylistActions(playlist, { onSelect })}
    >
      {children}
    </NativeActionTarget>
  );
}

export function NativeSongTarget({
  song,
  onSelect,
  ...props
}: Omit<ActionTargetProps, "entries" | "identity" | "title"> & {
  song: SongRow;
  onSelect?: (() => void) | undefined;
}) {
  const entries = useItemActions(
    { kind: "track", items: [{ song }] },
    { surface: "menu", finish: alreadyClosed, onSelect },
  );
  return (
    <NativeActionTarget
      {...props}
      identity={"song:" + song.id}
      title={song.title}
      entries={entries}
    />
  );
}

interface ActionTargetProps {
  identity: string;
  id?: number;
  title: string;
  description: string;
  entries: readonly {
    action: string;
    label: string;
    waiting?: boolean | undefined;
    destructive?: boolean;
    onPress: () => void;
  }[];
  onOpen: () => void;
  onMore: () => void;
  children?: ReactNode;
}
export function NativeActionTarget(props: ActionTargetProps) {
  return <BoundTarget key={props.identity} {...props} />;
}

function BoundTarget({
  id,
  title,
  description,
  entries,
  onOpen,
  onMore,
  children,
}: ActionTargetProps) {
  const { strings } = useLocalisation();
  const delay = useLongPressDelayMs();
  const [surface, ink] = useThemeColor(["surface", "foreground"]);
  const [scope, setScope] = useState(() => String(++nextScope));
  const last = useRef(0);
  const account = waveAccountNow();
  useEffect(() => {
    const subscription = WaveAccount.addListener("onSessionChanged", () =>
      setScope(String(++nextScope)),
    );
    return () => subscription.remove();
  }, []);
  const available = entries.filter((entry) => !entry.waiting && !entry.destructive);
  const actions = Object.fromEntries(available.map((entry) => [entry.action, entry.label]));
  actions.more = strings.settings.more;
  actions.cancel = strings.playlists.cancel;
  const key = JSON.stringify([scope, title, actions]);
  const active = useRef<string | null>(null);
  useLayoutEffect(() => {
    active.current = key;
    return () => {
      active.current = null;
    };
  }, [key, active]);
  const descriptor = JSON.stringify({
    scope,
    key,
    id: id ?? Number(scope),
    title,
    description,
    delay,
    actions,
    ink: processColor(ink),
    surface: processColor(surface),
  });
  return (
    <View>
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
        {children}
      </View>
      <NativeRow
        descriptor={descriptor}
        style={StyleSheet.absoluteFill}
        onTiming={({ nativeEvent: e }) => {
          if (e.binding !== key) return;
          perfMark(
            "interaction",
            JSON.stringify({
              id: e.gesture,
              kind: "longPressMenu",
              origin: "hold",
              outcome: e.drawMs === undefined ? "failed" : "settled",
              inputMs: e.inputMs,
              contentMs: e.readyMs,
              drawMs: e.drawMs,
            }),
          );
        }}
        onCommand={({ nativeEvent: e }) => {
          if (
            active.current !== key ||
            e.binding !== key ||
            account !== waveAccountNow() ||
            e.gesture <= last.current
          )
            return;
          last.current = e.gesture;
          perfMark(
            id === undefined ? "song.command" : "playlist.command",
            JSON.stringify({ gesture: e.gesture, atMs: e.atMs }),
          );
          if (e.action === "open") onOpen();
          else if (e.action === "more") onMore();
          else available.find((entry) => entry.action === e.action)?.onPress();
        }}
      />
    </View>
  );
}
