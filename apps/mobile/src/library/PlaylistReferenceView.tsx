import type { PlaylistRow, SongRow } from "@wave/client";
import { requireNativeView } from "expo";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { processColor, StyleSheet, View, type ViewProps } from "react-native";

import {
  acceptsNativeMenuCommand,
  itemActions,
  nativeMenuPlan,
  type ActionItem,
  type NativeMenuEntry,
  type NativeMenuPlan,
} from "@wave/core";
import { readMenuSound } from "@/library/findLyricsAndGenre";
import { useDislikedSongs } from "@/library/dislikes";
import { useCurrentPath } from "@/library/routes";
import { useLyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useMissingSongDownloadStatus } from "@/ytmusic/YtDownloads";
import { songsWithIds } from "@/library/sectionSongs";
import { currentPlaylists, knownPlaylists } from "@/library/playlists";
import { useLocalisation } from "@/localisation/localisation";
import { WaveAccount } from "@/native/waveAccount";
import { perfMark } from "@/perf/perf";
import { songMenuActions, useItemActions } from "@/playback/itemActions";
import { playTarget } from "@/playback/playTarget";
import { useLongPressDelayMs } from "@/settings/longPressDelay";
import { waveAccountNow } from "@/sync/waveSignedIn";
import { useThemeColor } from "@/theme/useThemeColor";

interface Props extends ViewProps {
  descriptor: string;
  onCommand: (e: {
    nativeEvent: {
      action: string;
      gesture: number;
      binding: string;
      atMs: number;
      /** A menu row's: the plan it was drawn from (Core's `NativeMenuCommand`). */
      item?: string;
      revision?: number;
    };
  }) => void;
  onTiming: (e: {
    nativeEvent: {
      phase?: "open" | "focus" | "dismiss";
      atMs?: number;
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
// Native gestures are process-wide. A newer sheet supersedes unresolved reads on any row.
let latestMenu = 0;
const alreadyClosed = () => {};

/**
 * The perf variant overlays a native gesture target on the existing artwork and text. Its hold
 * opens the Activity's one native menu (#2251) with the playlist's whole plan: Play and Shuffle,
 * as its sheet's play card and row, then Core's entries and the row's moves.
 */
export function PlaylistReferenceView({
  playlist,
  children,
  onSelect,
  onOpen,
  detail,
  moves = [],
}: {
  playlist: PlaylistRow;
  children?: ReactNode;
  onSelect: () => void;
  onOpen: () => void;
  detail: string;
  moves?: ActionTargetProps["entries"];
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

  const play = (shuffle: boolean) => () =>
    playTarget({ kind: "playlist", items: [playlist] }, shuffle);
  return (
    <NativeActionTarget
      identity={"playlist:" + playlist.id}
      id={playlist.id}
      title={playlist.name}
      description={playlist.name + ", " + detail}
      entries={[
        { action: "play", onPress: play(false) },
        { action: "shuffle", onPress: play(true) },
        ...entries,
        ...moves,
      ]}
      onOpen={onOpen}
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
      songId={song.id}
      onSelect={onSelect}
      title={song.title}
      entries={entries}
    />
  );
}

/** Paged Songs and Genre rows carry menu facts. Read the full song only for the chosen action. */
export function NativeSummaryTarget({
  facts,
  starred,
  songId,
  ...props
}: Omit<ActionTargetProps, "entries" | "identity"> & {
  facts: ActionItem;
  starred: boolean;
  songId: number;
}) {
  const disliked = useDislikedSongs().has(String(songId));
  const download = useMissingSongDownloadStatus(facts.missing ? songId : null);
  const plan = itemActions({
    kind: "track",
    surface: "menu",
    selectable: !!props.onSelect,
    items: [{ ...facts, favorite: starred, disliked, download }],
    here: useCurrentPath(),
    onlineLookups: useLyricsAndGenreLookupsEnabled(),
    ytMusic: useYtMusicEnabled(),
  });
  // Labelled from Core's catalogue by `nativeMenuPlan`; each runs as planned again at the tap.
  const entries = plan.map(({ action }) => ({ action }));
  return (
    <NativeActionTarget {...props} songId={songId} identity={"song:" + songId} entries={entries} />
  );
}

interface ActionTargetProps {
  identity: string;
  id?: number;
  songId?: number;
  onSelect?: (() => void) | undefined;
  title: string;
  description: string;
  /** The menu's entries, in order: labelled from Core's catalogue unless they bring a label. */
  entries: readonly (NativeMenuEntry & { onPress?: (() => void) | undefined })[];
  onOpen: () => void;
  children?: ReactNode;
}
export function NativeActionTarget(props: ActionTargetProps) {
  return <BoundTarget key={props.identity} {...props} />;
}

function BoundTarget({
  identity,
  id,
  songId,
  onSelect,
  title,
  description,
  entries,
  onOpen,
  children,
}: ActionTargetProps) {
  const { language } = useLocalisation();
  const delay = useLongPressDelayMs();
  const [surface, ink, danger, hairline, scrim] = useThemeColor([
    "surface",
    "foreground",
    "destructive",
    "separator",
    "scrim",
  ]);
  const [scope, setScope] = useState(() => String(++nextScope));
  const last = useRef(0);
  const account = waveAccountNow();
  useEffect(() => {
    const subscription = WaveAccount.addListener("onSessionChanged", () =>
      setScope(String(++nextScope)),
    );
    return () => subscription.remove();
  }, []);
  // Core's whole plan, published with the row ahead of any hold: the native host draws it on
  // the UI thread and each tap names its revision. A new account is a new item.
  const [published, publish] = useState<NativeMenuPlan | undefined>(undefined);
  const plan = nativeMenuPlan(published, {
    item: identity + "@" + scope,
    title,
    entries,
    language,
  });
  // The plan this target published last: an unchanged plan keeps its revision.
  if (plan !== published) publish(plan);
  const key = plan.item + "/" + plan.revision;
  const active = useRef<NativeMenuPlan | null>(null);
  useLayoutEffect(() => {
    active.current = plan;
    return () => {
      active.current = null;
    };
  }, [plan]);
  const descriptor = JSON.stringify({
    scope,
    key,
    id: id ?? songId ?? Number(scope),
    title,
    description,
    delay,
    plan,
    theme: {
      surface: processColor(surface),
      ink: processColor(ink),
      danger: processColor(danger),
      hairline: processColor(hairline),
      scrim: processColor(scrim),
    },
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
          if (e.phase) {
            if (e.phase === "open") latestMenu = Math.max(latestMenu, e.gesture);
            perfMark("menu." + e.phase, JSON.stringify({ gesture: e.gesture, atMs: e.atMs }));
            return;
          }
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
        onCommand={async ({ nativeEvent: e }) => {
          const shown = active.current;
          const open = e.action === "open";
          if (
            shown === null ||
            account !== waveAccountNow() ||
            !Number.isSafeInteger(e.gesture) ||
            e.gesture < latestMenu ||
            (open
              ? e.binding !== shown.item + "/" + shown.revision || e.gesture <= last.current
              : !acceptsNativeMenuCommand(shown, last.current, {
                  item: e.item ?? "",
                  revision: e.revision ?? -1,
                  action: e.action,
                  gesture: e.gesture,
                }))
          )
            return;
          last.current = e.gesture;
          perfMark(
            id === undefined ? "song.command" : "playlist.command",
            JSON.stringify({ gesture: e.gesture, atMs: e.atMs }),
          );
          const current = () =>
            active.current === shown &&
            last.current === e.gesture &&
            e.gesture >= latestMenu &&
            account === waveAccountNow();
          if (id !== undefined) {
            const rows = knownPlaylists() ?? (await currentPlaylists().catch(() => []));
            if (!current() || !rows.some((row) => row.id === id)) return;
          }
          if (songId !== undefined && !open) {
            const [[song], missingSound] = await Promise.all([
              songsWithIds([songId]).catch(() => []),
              e.action === "fixSong" ? readMenuSound([songId], []) : false,
            ]);
            if (!current() || song?.id !== songId) return;
            // Planned again from the state at the tap (#1643): the entry runs as planned now.
            songMenuActions(
              { kind: "track", items: [{ song }] },
              { finish: alreadyClosed, onSelect },
              missingSound,
              current,
            )
              .find((entry) => entry.action === e.action)
              ?.onPress();
            return;
          }
          if (open) onOpen();
          else entries.find((entry) => entry.action === e.action)?.onPress?.();
        }}
      />
    </View>
  );
}
