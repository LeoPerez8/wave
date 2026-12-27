import { useMemo, useState } from "react";
import { Image, ScrollView, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { ScreenHeader } from "@/components/ScreenHeader";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import {
  usePlaylist,
  useCurrentPlaylistTimelineSongs,
  usePlaylistTimelineVersions,
  usePlaylistTimelineVersionEntries,
} from "@/library/hooks";
import { useShownCollaborations } from "@/library/collaborativePlaylists";
import { parseId } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { recoverPlaylistTimeline, savePlaylistTimelineCopy } from "@/library/playlists";
import { playlistAbilities } from "@wave/core";
import { showError } from "@/overlay/alert";
import { playPlaylistEntries } from "@/library/PlaylistItems";
import { useThemeColor } from "@/theme/useThemeColor";
import { reliableTimelineAuthorName } from "@/library/playlistTimelinePresentation";
import type { StoredTimelineVersion } from "@wave/client";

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
  const missing =
    version?.songs.filter(
      (song) => song.source !== "unavailable" && !currentIds.includes(song.id),
    ) ?? [];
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
    version?.kind === "add"
      ? strings.playlists.timelineAdded
      : version?.kind === "remove"
        ? strings.playlists.timelineRemovedSongs
        : version?.kind === "recover"
          ? strings.playlists.timelineRecovered
          : strings.playlists.timelineMoved;
  const run = (promise: Promise<unknown>, done?: () => void) =>
    void promise
      .then(() => done?.())
      .catch((error: unknown) => showError(strings.playlists.timeline, error));
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={detail?.playlist.name} />
      <ScrollView contentContainerClassName="gap-3 px-4 pb-8">
        <View className="flex-row items-baseline">
          <Text variant="title2" style={{ color: accentColor }}>
            {side === "before" ? strings.playlists.timelineBefore : strings.playlists.timelineAfter}
          </Text>
          <Text variant="title2" className="text-headline">
            {` · ${strings.playlists.timelineVersion}`}
          </Text>
        </View>
        <Text variant="body" className="text-body text-secondary">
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
              run(savePlaylistTimelineCopy(playlistId, actionId, side, name), () => router.back())
            }
          />
        </View>
        <TextInput
          value={name}
          onChangeText={setEditedName}
          placeholder={strings.playlists.playlistName}
          placeholderTextColor="#999"
          className="min-h-12 rounded-2xl bg-fill px-4 text-body text-primary"
        />
        {version?.songs.map((song, index) => (
          <View
            key={`${song.id}:${index}`}
            className="min-h-14 flex-row items-center gap-3 rounded-xl bg-elevated px-3"
          >
            <Text variant="footnote" className="w-6 text-footnote text-secondary">
              {index + 1}
            </Text>
            {song.artworkUri ? (
              <Image
                source={{ uri: song.artworkUri }}
                accessibilityIgnoresInvertColors
                className="h-11 w-11 rounded-lg"
              />
            ) : (
              <View className="h-11 w-11 rounded-lg bg-fill" />
            )}
            <View className="flex-1">
              <Text variant="body" className="text-body">
                {song.title}
              </Text>
              <Text variant="footnote" className="text-footnote text-secondary">
                {song.artists.join(", ")}
                {song.source === "unavailable" ? ` · ${strings.playlists.unavailable(1)}` : ""}
              </Text>
            </View>
            {editable &&
              currentSongs !== undefined &&
              missing.some((candidate) => candidate.id === song.id) && (
                <TextButton
                  label={selected.includes(song.id) ? "✓" : "+"}
                  ink={accentColor}
                  accessibilityLabel={strings.playlists.timelineSelectSong(song.title)}
                  onPress={() =>
                    setSelected((ids) =>
                      ids.includes(song.id)
                        ? ids.filter((id) => id !== song.id)
                        : [...ids, song.id],
                    )
                  }
                />
              )}
          </View>
        ))}
        {version?.songs.length === 0 && (
          <Text variant="body" className="py-8 text-center text-secondary">
            {strings.playlists.timelineNoSongs}
          </Text>
        )}
        {editable && selected.length > 0 && (
          <TextButton
            label={strings.playlists.timelineRecoverSelected}
            ink={accentColor}
            onPress={() =>
              run(recoverPlaylistTimeline(playlistId, actionId, side, selected, currentIds), () =>
                setSelected([]),
              )
            }
          />
        )}
      </ScrollView>
    </View>
  );
}
