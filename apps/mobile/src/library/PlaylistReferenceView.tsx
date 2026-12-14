import type { PlaylistRow, SongRow } from "@wave/client";
import { requireNativeView } from "expo";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { processColor, StyleSheet, View, type ViewProps } from "react-native";

import { itemActions, isDestructiveAction, type ActionItem } from "@wave/core";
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
import { openPlaylistActions } from "@/playback/ActionsMenu";
import { songMenuActions, useItemActions } from "@/playback/itemActions";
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

/** The perf variant overlays a native gesture target on the existing artwork and text. */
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

  return (
    <NativeActionTarget
      identity={"playlist:" + playlist.id}
      id={playlist.id}
      title={playlist.name}
      description={playlist.name + ", " + detail}
      entries={[...entries, ...moves]}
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
  const { strings } = useLocalisation();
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
  const entries = plan.map(({ action }) => ({
    action,
    label: strings.itemActions.labels[action],
    destructive: isDestructiveAction(action),
  }));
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
  entries: readonly {
    action: string;
    label: string;
    waiting?: boolean | undefined;
    destructive?: boolean;
    onPress?: () => void;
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
  songId,
  onSelect,
  title,
  description,
  entries,
  onOpen,
  onMore,
  children,
}: ActionTargetProps) {
  const { strings } = useLocalisation();
  const delay = useLongPressDelayMs();
  const [surface, ink, danger] = useThemeColor(["surface", "foreground", "destructive"]);
  const [scope, setScope] = useState(() => String(++nextScope));
  const last = useRef(0);
  const account = waveAccountNow();
  useEffect(() => {
    const subscription = WaveAccount.addListener("onSessionChanged", () =>
      setScope(String(++nextScope)),
    );
    return () => subscription.remove();
  }, []);
  const available = entries.filter((entry) => !entry.waiting && entry.label.trim() !== "");
  const actions = Object.fromEntries(available.map((entry) => [entry.action, entry.label]));
  actions.more = strings.settings.more;
  actions.cancel = strings.playlists.cancel;
  const destructive = available.filter((entry) => entry.destructive).map((entry) => entry.action);
  // A capability removed and later restored must not revive a queued event.
  const signature = JSON.stringify([scope, title, actions, destructive]);
  const [revision, setRevision] = useState({ signature, number: 0 });
  if (revision.signature !== signature) setRevision({ signature, number: revision.number + 1 });
  const key = scope + "/" + revision.number;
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
    id: id ?? songId ?? Number(scope),
    title,
    description,
    delay,
    actions,
    destructive,
    danger: processColor(danger),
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
          if (
            active.current !== key ||
            e.binding !== key ||
            account !== waveAccountNow() ||
            (e.action !== "open" &&
              e.action !== "more" &&
              !available.some((entry) => entry.action === e.action)) ||
            !Number.isSafeInteger(e.gesture) ||
            e.gesture < latestMenu ||
            e.gesture <= last.current
          )
            return;
          last.current = e.gesture;
          perfMark(
            id === undefined ? "song.command" : "playlist.command",
            JSON.stringify({ gesture: e.gesture, atMs: e.atMs }),
          );
          const current = () =>
            active.current === key &&
            last.current === e.gesture &&
            e.gesture >= latestMenu &&
            account === waveAccountNow();
          if (id !== undefined) {
            const rows = knownPlaylists() ?? (await currentPlaylists().catch(() => []));
            if (!current() || !rows.some((row) => row.id === id)) return;
          }
          if (songId !== undefined && e.action !== "open") {
            const [[song], missingSound] = await Promise.all([
              songsWithIds([songId]).catch(() => []),
              e.action === "fixSong" ? readMenuSound([songId], []) : false,
            ]);
            if (!current() || song?.id !== songId) return;
            if (e.action !== "more") {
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
          }
          if (e.action === "open") onOpen();
          else if (e.action === "more") onMore();
          else available.find((entry) => entry.action === e.action)?.onPress?.();
        }}
      />
    </View>
  );
}
