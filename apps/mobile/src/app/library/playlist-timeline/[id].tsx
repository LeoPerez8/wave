import { useMemo, useState } from "react";
import { Image, ScrollView, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import IconCalendarEvent from "@tabler/icons-react-native/IconCalendarEvent";
import { Text, PlainText } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { ScreenHeader } from "@/components/ScreenHeader";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import {
  usePlaylist,
  usePlaylistTimeline,
  usePlaylistGraveyard,
  useHiddenPlaylistTimelineActions,
} from "@/library/hooks";
import { useShownCollaborations } from "@/library/collaborativePlaylists";
import { parseId } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { waveAccountNow, useWaveSignedIn } from "@/sync/waveSignedIn";
import { showError } from "@/overlay/alert";
import {
  restoreGraveyardItem,
  hidePlaylistTimelineAction,
  unhidePlaylistTimelineAction,
} from "@/library/playlists";
import { playlistAbilities } from "@wave/core";
import type { StoredTimelineRecord } from "@wave/client";
import {
  timelineHighlights,
  timelineDaysForSearch,
  timelineRemovals,
  reliableTimelineAuthorName,
  timelineBatchSongsForSearch,
  visibleLegacyPlaylistTimelineRecords,
} from "@/library/playlistTimelinePresentation";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

const empty: readonly StoredTimelineRecord[] = [];
const noHidden: readonly string[] = [];
const dayLabel = (at: number, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(at));

function Highlight({ text, query }: { text: string; query: string }) {
  const accent = useThemeColor("accent");
  return (
    <>
      {timelineHighlights(text, query).map(({ text, match }, index) => (
        <PlainText key={index} style={match ? { color: accent, fontWeight: "700" } : undefined}>
          {text}
        </PlainText>
      ))}
    </>
  );
}

export default function PlaylistTimelineScreen() {
  const { id, filter } = useLocalSearchParams<{ id: string; filter?: string }>();
  const playlistId = parseId(id);
  const { strings, language } = useLocalisation();
  const detail = usePlaylist(playlistId);
  const graveyard = usePlaylistGraveyard(playlistId) ?? [];
  const records = usePlaylistTimeline(playlistId) ?? empty;
  const signedIn = useWaveSignedIn();
  const accountId = signedIn === false ? "local" : waveAccountNow();
  const collaborations = useShownCollaborations();
  const hidden = useHiddenPlaylistTimelineActions(playlistId, accountId) ?? noHidden;
  const iconColor = useThemeColor("secondary");
  const accentColor = useThemeColor("accent");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"changes" | "removed">(
    filter === "removed" ? "removed" : "changes",
  );
  const [day, setDay] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const editable = playlistAbilities(
    collaborations.has(playlistId) ? "collaborative" : "owned",
  ).remove;
  const days = useMemo(() => timelineDaysForSearch(records, query), [records, query]);
  const filtered = days.filter((d) => day === null || d.day === day);
  const removed = timelineRemovals(graveyard, records, hidden).map(({ entry, action, hidden }) => {
    const song =
      entry.source === "library"
        ? { title: entry.track.title, artists: [entry.track.artist], artworkUri: null }
        : {
            title: entry.song.title,
            artists: entry.song.artists,
            artworkUri: entry.song.artworkUrl,
          };
    const key = `${entry.source}:${entry.itemId}`;
    return { ...song, key, action, hidden, itemId: entry.itemId, removedAt: entry.removedAt };
  });
  const removedRows = removed.filter((song) =>
    `${song.title} ${song.artists.join(" ")}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  const hiddenRecords = removedRows.filter((song) => song.hidden);
  const legacyRecords = visibleLegacyPlaylistTimelineRecords(records).filter(
    (record) => day === null || new Date(record.at).toLocaleDateString("en-CA") === day,
  );
  const locale = language === "pt-BR" ? "pt-BR" : "en";
  const choose = (side: "before" | "after", actionId: string) =>
    router.push({
      pathname: "/library/playlist-timeline/[id]/version",
      params: { id: String(playlistId), actionId, side },
    });
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader
        title={detail?.playlist.name}
        actions={
          <TextButton
            label={strings.playlists.timelineCalendar}
            accessibilityLabel={strings.playlists.timelineCalendar}
            onPress={() => setCalendarOpen((shown) => !shown)}
          >
            <IconCalendarEvent size={22} color={iconColor} />
          </TextButton>
        }
      />
      <ScrollView contentContainerClassName="gap-3 px-4 pb-8">
        <Text variant="title3" className="text-title3">
          {strings.playlists.timeline}
        </Text>
        {day && (
          <View className="flex-row justify-end">
            <Text variant="footnote" className="text-footnote text-secondary">
              {dayLabel(new Date(`${day}T12:00:00`).getTime(), locale)}
            </Text>
            <TextButton label={strings.playlists.timelineAllDays} onPress={() => setDay(null)} />
          </View>
        )}
        {calendarOpen && (
          <View className="gap-1 rounded-2xl bg-elevated p-2">
            {days.map((item) => (
              <TextButton
                key={item.day}
                label={dayLabel(new Date(`${item.day}T12:00:00`).getTime(), locale)}
                selected={day === item.day}
                onPress={() => {
                  setTab("changes");
                  setDay(item.day);
                  setCalendarOpen(false);
                }}
              />
            ))}
          </View>
        )}
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={strings.playlists.timelineSearch}
          placeholderTextColor="#999"
          className="min-h-12 rounded-2xl bg-fill px-4 text-body text-primary"
        />
        <View className="flex-row gap-2">
          <TextButton
            label={strings.playlists.timelineChanges}
            variant="pill"
            selected={tab === "changes"}
            onPress={() => {
              setTab("changes");
              setDay(null);
            }}
          />
          <TextButton
            label={strings.playlists.timelineRemoved}
            variant="pill"
            selected={tab === "removed"}
            onPress={() => {
              setTab("removed");
              setDay(null);
            }}
          />
        </View>
        {tab === "changes" && filtered.length === 0 && legacyRecords.length === 0 && (
          <Text variant="body" className="py-8 text-center text-secondary">
            {strings.playlists.timelineNoChanges}
          </Text>
        )}
        {tab === "changes" &&
          filtered.map((group) => (
            <View key={group.day} className="gap-2">
              <View className="flex-row items-center justify-between">
                <Text variant="title3" className="flex-1 text-headline">
                  {dayLabel(new Date(`${group.day}T12:00:00`).getTime(), locale)}
                </Text>

                <Press
                  accessibilityRole="button"
                  accessibilityLabel={strings.playlists.timelineEndOfDay}
                  onPress={() => choose("after", group.endId)}
                  className="min-h-12 justify-center px-2"
                >
                  <Text variant="footnote" className="text-footnote text-accent">
                    {strings.playlists.timelineEndOfDay}
                  </Text>
                </Press>
              </View>
              {group.actions.map((action) => (
                <View key={action.id} className="rounded-2xl bg-elevated p-3">
                  <Text variant="subheadline" className="text-subheadline">
                    {action.kind === "add"
                      ? strings.playlists.timelineAdded
                      : action.kind === "remove"
                        ? strings.playlists.timelineRemovedSongs
                        : action.kind === "recover"
                          ? strings.playlists.timelineRecovered
                          : strings.playlists.timelineMoved}
                  </Text>
                  <Text variant="footnote" className="text-footnote text-secondary">
                    {new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(
                      new Date(action.at),
                    )}
                    {(() => {
                      const author = reliableTimelineAuthorName(
                        action.authorId,
                        collaborations.get(playlistId)?.members ?? [],
                      );
                      return author ? ` · ${author}` : "";
                    })()}
                  </Text>
                  {timelineBatchSongsForSearch(action, query).map((song) => (
                    <View key={song.id} className="flex-row items-center gap-3 py-1">
                      {song.artworkUri ? (
                        <Image
                          source={{ uri: song.artworkUri }}
                          accessibilityIgnoresInvertColors
                          className="h-10 w-10 rounded-lg"
                        />
                      ) : (
                        <View className="h-10 w-10 rounded-lg bg-fill" />
                      )}
                      <View className="flex-1">
                        <Text variant="body">
                          <Highlight text={song.title} query={query} />
                        </Text>
                        <Text variant="footnote" className="text-footnote text-secondary">
                          <Highlight text={song.artists.join(", ")} query={query} />
                        </Text>
                      </View>
                    </View>
                  ))}
                  <View className="mt-2 flex-row justify-end gap-4">
                    <TextButton
                      label={strings.playlists.timelineBefore}
                      ink={accentColor}
                      onPress={() => choose("before", action.id)}
                    />
                    <TextButton
                      label={strings.playlists.timelineAfter}
                      ink={accentColor}
                      onPress={() => choose("after", action.id)}
                    />
                  </View>
                </View>
              ))}
            </View>
          ))}
        {tab === "changes" &&
          legacyRecords.map((record) => {
            const oldSong = graveyard.find((entry) => "legacy:" + entry.syncId === record.id);
            const title = oldSong
              ? oldSong.source === "library"
                ? oldSong.track.title
                : oldSong.song.title
              : strings.playlists.timelineRemovedSongs;
            const artists = oldSong
              ? oldSong.source === "library"
                ? [oldSong.track.artist]
                : oldSong.song.artists
              : [];
            return (
              <View key={record.id} className="rounded-2xl bg-elevated p-3">
                <Text variant="subheadline" className="text-subheadline">
                  {strings.playlists.timelineRemovedSongs}
                </Text>
                <Text variant="footnote" className="text-footnote text-secondary">
                  {new Intl.DateTimeFormat(locale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(record.at))}
                </Text>
                <Text variant="body">{title}</Text>
                {artists.length > 0 && (
                  <Text variant="footnote" className="text-footnote text-secondary">
                    {artists.join(", ")}
                  </Text>
                )}
              </View>
            );
          })}
        {tab === "removed" && removedRows.length === 0 && (
          <Text variant="body" className="py-8 text-center text-secondary">
            {strings.playlists.timelineNoChanges}
          </Text>
        )}
        {tab === "removed" &&
          removedRows
            .filter((song) => !song.hidden)
            .map(({ action, ...song }) => (
              <View key={song.key} className="gap-1 rounded-xl bg-elevated p-3">
                <View className="flex-row items-center gap-3">
                  {song.artworkUri ? (
                    <Image
                      source={{ uri: song.artworkUri }}
                      accessibilityIgnoresInvertColors
                      className="h-10 w-10 rounded-lg"
                    />
                  ) : (
                    <View className="h-10 w-10 rounded-lg bg-fill" />
                  )}
                  <View className="flex-1">
                    <Text variant="body">{song.title}</Text>
                    <Text variant="footnote" className="text-footnote text-secondary">
                      {song.artists.join(", ")}
                    </Text>
                  </View>
                </View>
                <Text variant="footnote" className="text-secondary">
                  {new Intl.DateTimeFormat(locale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(song.removedAt)}
                </Text>
                <View className="flex-row flex-wrap justify-end gap-2">
                  {action?.complete && (
                    <>
                      <TextButton
                        label={strings.playlists.timelineBefore}
                        ink={accentColor}
                        onPress={() => choose("before", action.id)}
                      />
                      <TextButton
                        label={strings.playlists.timelineAfter}
                        ink={accentColor}
                        onPress={() => choose("after", action.id)}
                      />
                    </>
                  )}
                  {editable && (
                    <TextButton
                      label={strings.playlists.timelineRecover}
                      ink={accentColor}
                      onPress={() =>
                        void restoreGraveyardItem(playlistId, song.itemId).catch((error) =>
                          showError(strings.playlists.timeline, error),
                        )
                      }
                    />
                  )}
                  {action && accountId && (
                    <TextButton
                      label={strings.playlists.timelineHide}
                      onPress={() =>
                        void hidePlaylistTimelineAction(playlistId, action.id, accountId).catch(
                          (error) => showError(strings.playlists.timeline, error),
                        )
                      }
                    />
                  )}
                </View>
              </View>
            ))}
        {tab === "removed" && accountId && hiddenRecords.length > 0 && (
          <View className="gap-2">
            <Text variant="title3" className="text-headline">
              {strings.playlists.timelineHiddenRemovals}
            </Text>
            {hiddenRecords.map(
              ({ action, key, title, artists }) =>
                action && (
                  <View
                    key={key}
                    className="flex-row items-center gap-3 rounded-xl bg-elevated px-3"
                  >
                    <View className="flex-1">
                      <Text variant="body">{title}</Text>
                      <Text variant="footnote" className="text-footnote text-secondary">
                        {artists.join(", ")}
                      </Text>
                    </View>
                    <TextButton
                      label={strings.playlists.timelineUnhide}
                      onPress={() =>
                        void unhidePlaylistTimelineAction(playlistId, action.id, accountId).catch(
                          (error) => showError(strings.playlists.timeline, error),
                        )
                      }
                    />
                  </View>
                ),
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
