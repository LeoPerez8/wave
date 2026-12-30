import { enterContent, MotionSlot } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { useCallback, useMemo, useState } from "react";
import { HistoricalSongRow } from "@/songs/SongRow";
import { FlatList, View } from "react-native";
import Animated from "react-native-reanimated";
import { router } from "@/lib/timingRouter";
import { useLocalSearchParams } from "expo-router";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { ScreenHeader } from "@/components/ScreenHeader";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import {
  recoverPlaylistTimeline,
  savePlaylistTimelineCopy,
  useCurrentPlaylistTimelineSongs,
  usePlaylistTimelineVersion,
  playlistTimelineVersionEntries,
} from "@/library/playlistTimeline";
import { useShownCollaborations } from "@/library/collaborativePlaylists";
import { parseId } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { usePlaylist } from "@/library/hooks";
import { TextField } from "@/components/TextField";
import { textStyle } from "@/components/textVariants";
import { playlistAbilities } from "@wave/core";
import { showError } from "@/overlay/alert";
import { playPlaylistEntries } from "@/library/PlaylistItems";
import { useThemeColor } from "@/theme/useThemeColor";
import {
  recoverableTimelineIds,
  reliableTimelineAuthorName,
} from "@/library/playlistTimelinePresentation";

const FIELD = `min-h-12 bg-fill px-4 ${textStyle("body").className}`;

export default function PlaylistTimelineVersionScreen() {
  const params = useLocalSearchParams<{ id: string; actionId: string; side: "before" | "after" }>();
  const playlistId = parseId(params.id);
  const actionId = String(params.actionId ?? "");
  const side = params.side === "before" ? "before" : "after";
  const { strings, language } = useLocalisation();
  const detail = usePlaylist(playlistId);
  const currentSongs = useCurrentPlaylistTimelineSongs(playlistId);
  const version = usePlaylistTimelineVersion(playlistId, actionId, side);
  // Built after the page opened: its songs fade in. One already kept is simply there.
  const [built] = useState(version === undefined);
  const collaborations = useShownCollaborations();
  const accentColor = useThemeColor("accent");
  const abilities = playlistAbilities(collaborations.has(playlistId) ? "collaborative" : "owned");
  const editable = abilities.remove;
  const [selected, setSelected] = useState<readonly string[]>([]);
  const toggle = useCallback(
    (id: string) =>
      setSelected((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id])),
    [],
  );
  const [editedName, setEditedName] = useState<string | null>(null);
  const name =
    editedName ??
    `${detail?.playlist.name ?? strings.playlists.timeline} (${strings.playlists.timelineCopySuffix})`;
  const currentIds = useMemo(() => currentSongs?.map((song) => song.id) ?? [], [currentSongs]);
  const missing = useMemo(
    () => recoverableTimelineIds(version?.songs ?? [], currentSongs ?? []),
    [version, currentSongs],
  );
  const recoverable = selected.filter((id) => missing.has(id));
  const locale = language === "pt-BR" ? "pt-BR" : "en";
  const timestamp = version
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
        new Date(version.at),
      )
    : "";
  const author = reliableTimelineAuthorName(
    version?.authorId ?? null,
    collaborations.get(playlistId)?.members ?? [],
  );
  const kind =
    version && version.kind !== "baseline" ? strings.playlists.timelineKinds[version.kind] : null;
  const run = (promise: Promise<unknown>, done?: () => void) =>
    void promise
      .then((result) => {
        if (result !== false) done?.();
      })
      .catch((error: unknown) => showError(strings.playlists.timeline, error));
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={detail?.playlist.name} />
      <FlatList
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
        data={version?.songs ?? []}
        keyExtractor={(song) => song.id}
        ListHeaderComponent={
          <View className="gap-3">
            <View className="flex-row items-baseline">
              <Text variant="title2" style={{ color: accentColor }}>
                {side === "before"
                  ? strings.playlists.timelineBefore
                  : strings.playlists.timelineAfter}
              </Text>
              <Text variant="title2">{` · ${strings.playlists.timelineVersion}`}</Text>
            </View>
            <MotionSwap swapKey={version ? "built" : "building"} wraps>
              <Text variant="body" tone="secondary">
                {timestamp}
                {kind ? ` · ${kind}` : ""}
                {author ? ` · ${author}` : ""} ·{" "}
                {strings.playlists.songs(version?.songs.length ?? 0)}
              </Text>
            </MotionSwap>
            <View className="flex-row gap-2">
              <TextButton
                label={strings.playlists.timelinePlay}
                ink={accentColor}
                disabled={!version}
                onPress={() =>
                  run(
                    playlistTimelineVersionEntries(playlistId, actionId, side).then((entries) =>
                      playPlaylistEntries(entries, undefined, {
                        kind: "playlist",
                        id: String(playlistId),
                      }),
                    ),
                  )
                }
              />
              <TextButton
                label={strings.playlists.timelineSaveCopy}
                ink={accentColor}
                onPress={() =>
                  version &&
                  run(savePlaylistTimelineCopy(playlistId, actionId, side, name), () =>
                    router.back(),
                  )
                }
              />
            </View>
            <TextField
              value={name}
              onChangeText={setEditedName}
              placeholder={strings.playlists.playlistName}
              className={FIELD}
            />
          </View>
        }
        renderItem={({ item: song, index }) => (
          <Animated.View entering={built ? enterContent : undefined}>
            <HistoricalSongRow
              id={song.id}
              title={song.title}
              subtitle={
                song.artists.join(", ") +
                (song.source === "unavailable" ? ` · ${strings.playlists.unavailable(1)}` : "")
              }
              artworkUri={song.artworkUri ?? null}
              position={index + 1}
              selected={selected.includes(song.id)}
              {...(editable && currentSongs !== undefined && missing.has(song.id)
                ? {
                    onToggle: toggle,
                    label: strings.playlists.timelineSelectSong(song.title),
                    ink: accentColor,
                  }
                : {})}
            />
          </Animated.View>
        )}
        ListFooterComponent={
          <View className="mt-3">
            {version?.songs.length === 0 && (
              <Text variant="body" tone="secondary" className="py-8 text-center">
                {strings.playlists.timelineNoSongs}
              </Text>
            )}
            <MotionSlot>
              {editable && currentSongs !== undefined && recoverable.length > 0 && (
                <TextButton
                  label={strings.playlists.timelineRecoverSelected}
                  ink={accentColor}
                  onPress={() =>
                    run(
                      recoverPlaylistTimeline(playlistId, actionId, side, recoverable, currentIds),
                      () => setSelected([]),
                    )
                  }
                />
              )}
            </MotionSlot>
          </View>
        }
      />
    </View>
  );
}
