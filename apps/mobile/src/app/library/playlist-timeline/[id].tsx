import { useMemo, useState } from "react";
import { Image, ScrollView, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Text } from "@/components/Text";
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
import { waveAccountNow } from "@/sync/waveSignedIn";
import { hidePlaylistTimelineAction, unhidePlaylistTimelineAction } from "@/library/playlists";
import { playlistTimelineDays, searchTimelineAction } from "@wave/core";
import type { StoredTimelineRecord } from "@wave/client";
import { visiblePlaylistTimelineActions } from "@/library/playlistTimelinePresentation";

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
  const needle = query.trim();
  if (!needle) return <Text variant="body">{text}</Text>;
  const lower = text.toLocaleLowerCase();
  const find = needle.toLocaleLowerCase();
  const parts = [];
  let start = 0;
  let at = lower.indexOf(find);
  while (at >= 0) {
    if (at > start)
      parts.push(
        <Text variant="body" key={`t${start}`}>
          {text.slice(start, at)}
        </Text>,
      );
    parts.push(
      <Text variant="body" key={`h${at}`} className="text-accent">
        {text.slice(at, at + needle.length)}
      </Text>,
    );
    start = at + needle.length;
    at = lower.indexOf(find, start);
  }
  if (start < text.length)
    parts.push(
      <Text variant="body" key={`t${start}`}>
        {text.slice(start)}
      </Text>,
    );
  return <Text variant="body">{parts}</Text>;
}

export default function PlaylistTimelineScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const playlistId = parseId(id);
  const { strings, language } = useLocalisation();
  const detail = usePlaylist(playlistId);
  const graveyard = usePlaylistGraveyard(playlistId) ?? [];
  const records = usePlaylistTimeline(playlistId) ?? empty;
  const accountId = waveAccountNow();
  const collaborations = useShownCollaborations();
  const hidden = useHiddenPlaylistTimelineActions(playlistId, accountId) ?? noHidden;
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"changes" | "removed">("changes");
  const [day, setDay] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const days = useMemo(
    () => playlistTimelineDays(visiblePlaylistTimelineActions(records, hidden)),
    [records, hidden],
  );
  const filtered = days.filter(
    (d) =>
      (day === null || d.day === day) &&
      d.actions.some((action) => searchTimelineAction(action, query).length > 0),
  );
  const removed = [...graveyard]
    .sort((a, b) => b.removedAt - a.removedAt)
    .reduce((latest, entry) => {
      const song =
        entry.source === "library"
          ? { title: entry.track.title, artists: [entry.track.artist], artworkUri: null }
          : {
              title: entry.song.title,
              artists: entry.song.artists,
              artworkUri: entry.song.artworkUrl,
            };
      const key = `${song.title}:${song.artists.join(":")}`.toLocaleLowerCase();
      if (!latest.has(key)) latest.set(key, { ...song, key, removedAt: entry.removedAt });
      return latest;
    }, new Map<string, { title: string; artists: readonly string[]; artworkUri: string | null; key: string; removedAt: number }>());
  const removedRows = [...removed.values()].filter((song) =>
    `${song.title} ${song.artists.join(" ")}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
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
      <ScreenHeader title={detail?.playlist.name ?? strings.playlists.timeline} />
      <ScrollView contentContainerClassName="gap-3 px-4 pb-8">
        <Text variant="title3" className="text-title3">
          {strings.playlists.timeline}
        </Text>
        <View className="flex-row justify-end">
          <TextButton
            label={
              day
                ? dayLabel(new Date(`${day}T12:00:00`).getTime(), locale)
                : strings.playlists.timelineCalendar
            }
            onPress={() => setCalendarOpen((shown) => !shown)}
          />
          {day && (
            <TextButton label={strings.playlists.timelineAllDays} onPress={() => setDay(null)} />
          )}
        </View>
        {calendarOpen && (
          <View className="gap-1 rounded-2xl bg-elevated p-2">
            {days.map((item) => (
              <TextButton
                key={item.day}
                label={dayLabel(new Date(`${item.day}T12:00:00`).getTime(), locale)}
                selected={day === item.day}
                onPress={() => {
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
        {tab === "changes" && filtered.length === 0 && (
          <Text variant="body" className="py-8 text-center text-secondary">
            {strings.playlists.timelineNoChanges}
          </Text>
        )}
        {tab === "changes" &&
          filtered.map((group) => (
            <View key={group.day} className="gap-2">
              <View className="flex-row items-center justify-between">
                <Text variant="title3" className="text-headline">
                  {dayLabel(new Date(`${group.day}T12:00:00`).getTime(), locale)}
                </Text>
                <Text variant="footnote" className="text-footnote text-secondary">
                  {strings.playlists.timelineEndOfDay}
                </Text>
              </View>
              {[...group.actions].reverse().map((action) => (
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
                    {action.authorId
                      ? collaborations
                          .get(playlistId)
                          ?.members.find((member) => member.accountId === action.authorId)?.name
                        ? ` · ${collaborations.get(playlistId)?.members.find((member) => member.accountId === action.authorId)?.name}`
                        : ""
                      : ""}
                  </Text>
                  {searchTimelineAction(action, query).map((song) => (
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
                      onPress={() => choose("before", action.id)}
                    />
                    <TextButton
                      label={strings.playlists.timelineAfter}
                      onPress={() => choose("after", action.id)}
                    />
                    {accountId && (
                      <TextButton
                        label={strings.playlists.timelineHide}
                        onPress={() =>
                          void hidePlaylistTimelineAction(playlistId, action.id, accountId)
                        }
                      />
                    )}
                  </View>
                </View>
              ))}
            </View>
          ))}
        {tab === "removed" && removedRows.length === 0 && (
          <Text variant="body" className="py-8 text-center text-secondary">
            {strings.playlists.timelineNoChanges}
          </Text>
        )}
        {tab === "removed" &&
          removedRows.map((song) => (
            <View
              key={song.key}
              className="min-h-14 flex-row items-center gap-3 rounded-xl bg-elevated px-3"
            >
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
          ))}
        {hidden.length > 0 && (
          <View className="gap-2">
            <Text variant="title3" className="text-headline">
              {strings.playlists.timelineHidden}
            </Text>
            {hidden.map((actionId) => (
              <TextButton
                key={actionId}
                label={strings.playlists.timelineUnhide}
                onPress={() =>
                  accountId && void unhidePlaylistTimelineAction(playlistId, actionId, accountId)
                }
              />
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
