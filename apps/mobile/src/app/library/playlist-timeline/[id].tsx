import { useMemo, useRef, useState } from "react";
import { HistoricalSongRow } from "@/songs/SongRow";
import { playPlaylistEntries } from "@/library/PlaylistItems";
import { Artwork } from "@/catalog/Artwork";
import { artworkUri } from "@wave/client/artworkUri";
import { FlatList, View } from "react-native";
import Animated from "react-native-reanimated";
import { router } from "@/lib/timingRouter";
import { useLocalSearchParams } from "expo-router";
import IconCalendarEvent from "@tabler/icons-react-native/IconCalendarEvent";
import { Text, PlainText } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { ScreenHeader } from "@/components/ScreenHeader";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { usePlaylist, usePlaylistRemovals } from "@/library/hooks";
import { useShownCollaborations } from "@/library/collaborativePlaylists";
import { parseId } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { useWaveAccount, useWaveSignedIn } from "@/sync/waveSignedIn";
import { showError } from "@/overlay/alert";
import {
  usePlaylistTimeline,
  useHiddenPlaylistTimelineActions,
  hidePlaylistTimelineAction,
  unhidePlaylistTimelineAction,
} from "@/library/playlistTimeline";
import { restoreRemovedPlaylistItem } from "@/library/playlists";
import { TextField } from "@/components/TextField";
import { textStyle } from "@/components/textVariants";
import { RADIUS, playlistAbilities } from "@wave/core";
import type { StoredTimelineRecord } from "@wave/client";
import {
  timelineHighlights,
  timelineDaysForSearch,
  timelineRemovals,
  reliableTimelineAuthorName,
  timelineChangeRows,
  legacyTimelineRows,
} from "@/library/playlistTimelinePresentation";
import { IconButton } from "@/components/IconButton";
import { useThemeColor } from "@/theme/useThemeColor";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { visibleCellTransition } from "@/motion/visibleCellTransition";

const TIMELINE_ARTWORK_SIZE = 40;
const FIELD = `min-h-12 bg-fill px-4 ${textStyle("body").className}`;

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
        <PlainText key={index} style={match ? { color: accent } : undefined}>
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
  const removals = usePlaylistRemovals(playlistId) ?? [];
  const records = usePlaylistTimeline(playlistId) ?? empty;
  const signedIn = useWaveSignedIn();
  const account = useWaveAccount();
  const accountId = signedIn === false ? "local" : account;
  const collaborations = useShownCollaborations();
  const hidden = useHiddenPlaylistTimelineActions(playlistId, accountId) ?? noHidden;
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
  const entries = removals.map((entry) => {
    const song =
      entry.source === "library"
        ? {
            title: entry.track.title,
            artists: [entry.track.artist],
            artworkUri: artworkUri(entry.track),
          }
        : {
            title: entry.song.title,
            artists: entry.song.artists,
            artworkUri: entry.song.artworkUrl,
          };
    const key = `${entry.source}:${entry.itemId}`;
    return {
      ...song,
      original: entry,
      key,
      syncId: entry.syncId,
      itemId: entry.itemId,
      removedAt: entry.removedAt,
    };
  });

  type Removed = ReturnType<typeof timelineRemovals<(typeof entries)[number]>>[number];
  type Row =
    | ReturnType<typeof timelineChangeRows>[number]
    | { type: "calendar"; key: string; day: string; first: boolean; last: boolean }
    | { type: "controls" | "empty" | "hiddenTitle"; key: string }
    | { type: "legacy"; key: string; value: ReturnType<typeof legacyTimelineRows>[number] }
    | { type: "removed"; index: number; key: string; value: Removed }
    | { type: "hidden"; key: string; value: Removed };
  const list = useRef<FlatList<Row>>(null);
  const rows: Row[] = [];
  const playable: (typeof removals)[number][] = [];
  if (calendarOpen)
    days.forEach((item, index) =>
      rows.push({
        type: "calendar",
        key: "calendar:" + item.day,
        day: item.day,
        first: index === 0,
        last: index === days.length - 1,
      }),
    );
  rows.push({ type: "controls", key: "controls" });
  const start = rows.length;
  if (tab === "changes") {
    for (const row of timelineChangeRows(filtered)) rows.push(row);
    for (const value of legacyTimelineRows(records, entries, query)) {
      if (day === null || new Date(value.record.at).toLocaleDateString("en-CA") === day)
        rows.push({ type: "legacy", key: value.record.id, value });
    }
  } else {
    const removed = timelineRemovals(entries, records, hidden, query);
    for (const value of removed) {
      if (value.hidden) continue;
      rows.push({ type: "removed", index: playable.length, key: value.entry.key, value });
      playable.push(value.entry.original);
    }
    const hiddenRows = removed.filter((row) => row.hidden);
    if (accountId && hiddenRows.length) {
      rows.push({ type: "hiddenTitle", key: "hiddenTitle" });
      for (const value of hiddenRows) rows.push({ type: "hidden", key: value.entry.key, value });
    }
  }
  if (rows.length === start) rows.push({ type: "empty", key: "empty" });
  const locale = language === "pt-BR" ? "pt-BR" : "en";
  const choose = (side: "before" | "after", actionId: string) =>
    router.push({
      pathname: "/library/playlist-timeline/[id]/version",
      params: { id: String(playlistId), actionId, side },
    });
  const versionButtons = (actionId: string) => (
    <>
      <TextButton
        label={strings.playlists.timelineBefore}
        ink={accentColor}
        onPress={() => choose("before", actionId)}
      />
      <TextButton
        label={strings.playlists.timelineAfter}
        ink={accentColor}
        onPress={() => choose("after", actionId)}
      />
    </>
  );
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader
        title={detail?.playlist.name}
        actions={
          <IconButton
            icon={IconCalendarEvent}
            label={strings.playlists.timelineCalendar}
            onPress={() => {
              list.current?.scrollToOffset({ offset: 0, animated: false });
              setCalendarOpen((shown) => !shown);
            }}
          />
        }
      />

      <FlatList
        ref={list}
        data={rows}
        keyExtractor={(row) => row.key}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
        ListHeaderComponent={
          <View className="gap-3">
            <Text variant="title3">{strings.playlists.timeline}</Text>
            {day && (
              <View className="flex-row justify-end">
                <Text variant="footnote" tone="secondary">
                  {dayLabel(new Date(`${day}T12:00:00`).getTime(), locale)}
                </Text>
                <TextButton
                  label={strings.playlists.timelineAllDays}
                  onPress={() => setDay(null)}
                />
              </View>
            )}
          </View>
        }
        renderItem={({ item }) => {
          switch (item.type) {
            case "calendar":
              return (
                <Animated.View
                  layout={visibleCellTransition}
                  entering={enterContent}
                  exiting={leaveContent}
                >
                  <View
                    className="bg-elevated px-2"
                    style={{
                      marginTop: item.first ? 12 : 0,
                      paddingTop: item.first ? 8 : 4,
                      paddingBottom: item.last ? 8 : 0,
                      borderTopLeftRadius: item.first ? RADIUS.choice : 0,
                      borderTopRightRadius: item.first ? RADIUS.choice : 0,
                      borderBottomLeftRadius: item.last ? RADIUS.choice : 0,
                      borderBottomRightRadius: item.last ? RADIUS.choice : 0,
                    }}
                  >
                    <TextButton
                      key={item.day}
                      label={dayLabel(new Date(`${item.day}T12:00:00`).getTime(), locale)}
                      selected={day === item.day}
                      onPress={() => {
                        setTab("changes");
                        list.current?.scrollToOffset({ offset: 0, animated: false });
                        setDay(item.day);
                        setCalendarOpen(false);
                      }}
                    />
                  </View>
                </Animated.View>
              );
            case "controls":
              return (
                <View className="mt-3 gap-3">
                  <TextField
                    value={query}
                    onChangeText={setQuery}
                    placeholder={strings.playlists.timelineSearch}
                    className={FIELD}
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
                </View>
              );
            case "empty":
              return (
                <Text variant="body" tone="secondary" className="py-8 text-center">
                  {strings.playlists.timelineNoChanges}
                </Text>
              );
            case "day": {
              const { group } = item;
              return (
                <View className="mt-3 flex-row items-center justify-between">
                  <Text variant="title3" className="flex-1">
                    {dayLabel(new Date(`${group.day}T12:00:00`).getTime(), locale)}
                  </Text>

                  <TextButton
                    label={strings.playlists.timelineEndOfDay}
                    onPress={() => choose("after", group.endId)}
                  />
                </View>
              );
            }
            case "action": {
              const { action } = item;
              return (
                <View
                  className="mt-2 bg-elevated px-3 pt-3"
                  style={{
                    borderTopLeftRadius: RADIUS.choice,
                    borderTopRightRadius: RADIUS.choice,
                  }}
                >
                  <Text variant="subheadline">{strings.playlists.timelineKinds[action.kind]}</Text>
                  <Text variant="footnote" tone="secondary">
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
                </View>
              );
            }
            case "song": {
              const { song } = item;
              return (
                <HistoricalSongRow
                  id={song.id}
                  title={song.title}
                  subtitle={song.artists.join(", ")}
                  artworkUri={song.artworkUri ?? null}
                  Highlight={Highlight}
                  query={query}
                />
              );
            }
            case "versions":
              return (
                <View
                  className="flex-row justify-end gap-4 bg-elevated px-3 pt-2 pb-3"
                  style={{
                    borderBottomLeftRadius: RADIUS.choice,
                    borderBottomRightRadius: RADIUS.choice,
                  }}
                >
                  {versionButtons(item.actionId)}
                </View>
              );
            case "legacy": {
              const { record, song } = item.value;
              return (
                <View
                  key={record.id}
                  style={{ borderRadius: RADIUS.choice }}
                  className="mt-3 bg-elevated p-3"
                >
                  <Text variant="subheadline">{strings.playlists.timelineKinds.remove}</Text>
                  <Text variant="footnote" tone="secondary">
                    {new Intl.DateTimeFormat(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(record.at))}
                  </Text>
                  <Text variant="body">
                    {song ? (
                      <Highlight text={song.title} query={query} />
                    ) : (
                      strings.playlists.timelineKinds.remove
                    )}
                  </Text>
                  {song && song.artists.length > 0 && (
                    <Text variant="footnote" tone="secondary">
                      <Highlight text={song.artists.join(", ")} query={query} />
                    </Text>
                  )}
                </View>
              );
            }
            case "removed": {
              const { action, entry: song } = item.value;
              return (
                <View
                  key={song.key}
                  style={{ borderRadius: RADIUS.choice }}
                  className="mt-3 gap-1 bg-elevated p-3"
                >
                  <TextButton
                    className="flex-row items-center gap-3"
                    label={strings.playbackText.play}
                    accessibilityLabel={[
                      strings.playbackText.play,
                      song.title,
                      ...song.artists,
                    ].join(", ")}
                    onPress={() =>
                      playPlaylistEntries(playable, item.index, {
                        kind: "playlist",
                        id: String(playlistId),
                      })
                    }
                  >
                    <Artwork
                      uri={song.artworkUri ?? undefined}
                      size={TIMELINE_ARTWORK_SIZE}
                      radius={RADIUS.row}
                    />
                    <View className="flex-1">
                      <Text variant="body">{song.title}</Text>
                      <Text variant="footnote" tone="secondary">
                        {song.artists.join(", ")}
                      </Text>
                    </View>
                  </TextButton>
                  <Text variant="footnote" tone="secondary">
                    {new Intl.DateTimeFormat(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(song.removedAt)}
                  </Text>
                  <View className="flex-row flex-wrap justify-end gap-2">
                    {action?.complete && versionButtons(action.id)}
                    {editable && (
                      <TextButton
                        label={strings.playlists.timelineRecover}
                        ink={accentColor}
                        onPress={() =>
                          void restoreRemovedPlaylistItem(playlistId, song.itemId).catch((error) =>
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
              );
            }
            case "hiddenTitle":
              return (
                <Text variant="title3" className="mt-3">
                  {strings.playlists.timelineHiddenRemovals}
                </Text>
              );
            case "hidden": {
              const {
                action,
                entry: { key, title, artists },
              } = item.value;
              return accountId && action ? (
                <View
                  key={key}
                  style={{ borderRadius: RADIUS.choice }}
                  className="mt-2 flex-row items-center gap-3 bg-elevated px-3"
                >
                  <View className="flex-1">
                    <Text variant="body">{title}</Text>
                    <Text variant="footnote" tone="secondary">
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
              ) : null;
            }
          }
        }}
      />
    </View>
  );
}
