import { useMemo, useState } from "react";
import { Image, FlatList, View } from "react-native";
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
  usePlaylistTimelineVersions,
  usePlaylistTimelineVersionEntries,
} from "@/library/playlistTimeline";
import { useShownCollaborations } from "@/library/collaborativePlaylists";
import { parseId } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { usePlaylist } from "@/library/hooks";
import { TextField } from "@/components/TextField";
import { textStyle } from "@/components/textVariants";
import { RADIUS, playlistAbilities } from "@wave/core";
import { showError } from "@/overlay/alert";
import { playPlaylistEntries } from "@/library/PlaylistItems";
import { useThemeColor } from "@/theme/useThemeColor";
import {
  recoverableTimelineIds,
  reliableTimelineAuthorName,
} from "@/library/playlistTimelinePresentation";
import type { StoredTimelineVersion } from "@wave/client";

const FIELD = `min-h-12 bg-fill px-4 ${textStyle("body").className}`;

const noVersions: readonly StoredTimelineVersion[] = [];

export default function PlaylistTimelineVersionScreen() {
  const params = useLocalSearchParams<{ id: string; actionId: string; side: "before" | "after" }>();
  const playlistId = parseId(params.id);
  const actionId = String(params.actionId ?? "");
  const side = params.side === "before" ? "before" : "after";
  const { strings, language } = useLocalisation();
  const detail = usePlaylist(playlistId);
  const currentSongs = useCurrentPlaylistTimelineSongs(playlistId);
  const versions = usePlaylistTimelineVersions(playlistId) ?? noVersions;
  const version = versions.find(
    (candidate) => candidate.actionId === actionId && candidate.side === side,
  );
  const playbackEntries = usePlaylistTimelineVersionEntries(playlistId, actionId, side);
  const collaborations = useShownCollaborations();
  const accentColor = useThemeColor("accent");
  const abilities = playlistAbilities(collaborations.has(playlistId) ? "collaborative" : "owned");
  const editable = abilities.remove;
  const [selected, setSelected] = useState<readonly string[]>([]);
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
            <Text variant="body" tone="secondary">
              {timestamp}
              {kind ? ` · ${kind}` : ""}
              {author ? ` · ${author}` : ""} · {strings.playlists.songs(version?.songs.length ?? 0)}
            </Text>
            <View className="flex-row gap-2">
              <TextButton
                label={strings.playlists.timelinePlay}
                ink={accentColor}
                disabled={playbackEntries === undefined}
                onPress={() =>
                  playPlaylistEntries(playbackEntries ?? [], undefined, {
                    kind: "playlist",
                    id: String(playlistId),
                  })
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
          <View
            style={{ borderRadius: RADIUS.choice }}
            className="mt-3 min-h-14 flex-row items-center gap-3 bg-elevated px-3"
          >
            <Text variant="footnote" tone="secondary" className="w-6">
              {index + 1}
            </Text>
            {song.artworkUri ? (
              <Image
                source={{ uri: song.artworkUri }}
                accessibilityIgnoresInvertColors
                className="h-11 w-11"
                style={{ borderRadius: RADIUS.row }}
              />
            ) : (
              <View style={{ borderRadius: RADIUS.row }} className="h-11 w-11 bg-fill" />
            )}
            <View className="flex-1">
              <Text variant="body">{song.title}</Text>
              <Text variant="footnote" tone="secondary">
                {song.artists.join(", ")}
                {song.source === "unavailable" ? ` · ${strings.playlists.unavailable(1)}` : ""}
              </Text>
            </View>
            {editable && currentSongs !== undefined && missing.has(song.id) && (
              <TextButton
                label={selected.includes(song.id) ? "✓" : "+"}
                ink={accentColor}
                accessibilityLabel={strings.playlists.timelineSelectSong(song.title)}
                onPress={() =>
                  setSelected((ids) =>
                    ids.includes(song.id) ? ids.filter((id) => id !== song.id) : [...ids, song.id],
                  )
                }
              />
            )}
          </View>
        )}
        ListFooterComponent={
          <View className="mt-3">
            {version?.songs.length === 0 && (
              <Text variant="body" tone="secondary" className="py-8 text-center">
                {strings.playlists.timelineNoSongs}
              </Text>
            )}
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
          </View>
        }
      />
    </View>
  );
}
