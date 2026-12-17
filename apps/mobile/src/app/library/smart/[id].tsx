import IconDots from "@tabler/icons-react-native/IconDots";
import IconSparkles from "@tabler/icons-react-native/IconSparkles";
import IconWifiOff from "@tabler/icons-react-native/IconWifiOff";
import {
  largeCoverRadius,
  listDuration,
  madeForYouEmpty,
  madeForYouName,
  madeForYouReleaseLine,
  madeForYouSummary,
  type MixedSong,
} from "@wave/core";
import type { SongRow } from "@wave/client";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useWindowDimensions, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Mosaic } from "@/catalog/Mosaic";
import { LineWithActions, PlayShuffle } from "@/catalog/PlayShuffle";
import { useChromeInset } from "@/chrome/chrome";
import {
  CompactTitleFrame,
  CompactTitleHead,
  CompactTitleMark,
  useCompactTitleTopList,
} from "@/components/CompactTitle";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { songCount } from "@/library/TrackList";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import {
  smartDuration,
  smartMosaic,
  useSmartPlaylist,
  type SmartEntry,
} from "@/madeForYou/madeForYou";
import { openSmartPlaylistActions } from "@/madeForYou/SmartPlaylistCards";
import { connectivityNow, subscribeConnectivity } from "@/native/waveNative";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { playDiscoverSongs } from "@/playback/actions";
import { SongList } from "@/songs/SongList";
import { mixedSongEntry, openMixedSongActions, runMixedSongSwipe } from "@/songs/mixedSongs";
import type { SongListEntry } from "@/songs/songListSources";
import { useYtMusicEnabled } from "@/settings/ytMusic";

/** A row of the page: a release's thin line (New releases for you) or one of its songs. */
type Item =
  | { readonly type: "release"; readonly key: string; readonly line: string }
  | {
      readonly type: "song";
      readonly key: string;
      readonly entry: SmartEntry;
      readonly place: number;
    };

const keyOf = (item: Item): string => item.key;

const listed = (entry: SmartEntry): MixedSong<NativeYtSong, SongRow> =>
  entry.source === "library"
    ? { source: "library", track: entry.track }
    : { source: "stream", song: entry.song };

const useOnline = (): boolean =>
  useSyncExternalStore(subscribeConnectivity, () => connectivityNow().online);

/**
 * A smart playlist (Made for you): the playlist page of every playlist, with its mosaic, name,
 * a ✦ line saying where its songs come from and when it changes, the count line with its ⋯, Play
 * and Shuffle, then its songs in the rule's order. Play only: no sort, no Add Songs, no edit
 * mode, no drag, no swipe to remove. Throwbacks shows each song's plays that week ("9×"),
 * Global top its chart place, New releases for you a thin line over each release's songs.
 */
export default function SmartPlaylistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { strings } = useLocalisation();
  const playlist = useSmartPlaylist(id ?? "");
  return (
    <CompactTitleFrame title={playlist ? madeForYouName(playlist.id, strings) : undefined}>
      <SmartPlaylistPage id={id ?? ""} />
    </CompactTitleFrame>
  );
}

function SmartPlaylistPage({ id }: { id: string }) {
  const { language, strings } = useLocalisation();
  const { width } = useWindowDimensions();
  const bottomInset = useChromeInset();
  const playlist = useSmartPlaylist(id);
  const online = useOnline();
  const ytMusic = useYtMusicEnabled();
  useScreenContent(playlist !== undefined);
  const { list, listProps } = useCompactTitleTopList();
  const context = useMemo(() => ({ kind: "smart", id }) as const, [id]);
  const songs = useMemo(() => (playlist?.songs ?? []).map(listed), [playlist]);
  const items = useMemo((): readonly Item[] => {
    if (!playlist) return [];
    return playlist.songs.flatMap((entry, place): Item[] => {
      const key = entry.source === "library" ? `l${entry.track.id}` : `y${entry.song.videoId}`;
      const song: Item = { type: "song", key, entry, place };
      if (entry.release?.first !== true) return [song];
      return [
        {
          type: "release",
          key: `r${entry.release.key}`,
          line: madeForYouReleaseLine(entry.release, strings, language),
        },
        song,
      ];
    });
  }, [playlist, strings, language]);
  const source = useCallback((item: Item): SongListEntry => {
    if (item.type === "release")
      return { source: { kind: "discHeader", key: item.key, label: item.line } };
    const { entry } = item;
    return mixedSongEntry(
      listed(entry),
      entry.position !== undefined
        ? { leading: { kind: "rankedCover", number: entry.position } }
        : entry.plays !== undefined
          ? { countedPlays: entry.plays }
          : undefined,
      true,
    );
  }, []);
  const play = useCallback(
    (start: number | undefined, shuffle = false) =>
      void playDiscoverSongs(songs, start, context, { shuffle }),
    [songs, context],
  );

  const cover = width - grid.margin * 2;
  const streams = (playlist?.songs ?? []).filter((entry) => entry.source === "stream").length;
  const files = (playlist?.songs.length ?? 0) - streams;
  const offline = streams > 0 && (!online || !ytMusic);
  // Before the first lookup the count line says what it waits for; offline, a quiet line under it.
  const countLine =
    playlist === undefined || playlist === null
      ? songCount(0, strings)
      : playlist.status === "loading"
        ? playlist.id === "global-top"
          ? strings.madeForYou.loading.globalTop
          : strings.madeForYou.loading.releasesForYou
        : playlist.songs.length === 0
          ? songCount(0, strings)
          : `${songCount(playlist.songs.length, strings)} · ${
              listDuration(smartDuration(playlist.songs), strings.library) ??
              strings.library.minutes(1)
            }`;
  const statusLine = offline && !online ? strings.madeForYou.offlineCount(files) : null;
  const now = Date.now();
  const menu = playlist ? (
    <IconButton
      icon={IconDots}
      label={strings.madeForYou.actions}
      opensMenu
      onPress={() => openSmartPlaylistActions(playlist)}
    />
  ) : null;

  const head =
    playlist === undefined ? null : playlist === null ? (
      <EmptyState
        icon={IconSparkles}
        title={strings.madeForYou.gone.title}
        message={strings.madeForYou.gone.message}
      />
    ) : (
      <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
        <Mosaic paths={smartMosaic(playlist.songs)} size={cover} radius={largeCoverRadius(cover)} />
        <View style={{ gap: CELL / 2 }}>
          <CompactTitleMark>
            <Text variant="title1" accessibilityRole="header">
              {madeForYouName(playlist.id, strings)}
            </Text>
          </CompactTitleMark>
          <Text variant="subheadline" tone="secondary">
            <Text variant="subheadline" tone="accent">
              {`${strings.madeForYou.mark} `}
            </Text>
            {madeForYouSummary(playlist, now, strings, language)}
          </Text>
          <LineWithActions actions={menu}>
            <Text variant="catalog" tone="secondary" tabular>
              {countLine}
            </Text>
          </LineWithActions>
          {statusLine !== null && (
            <Text variant="footnote" tone="secondary">
              {statusLine}
            </Text>
          )}
        </View>
        {playlist.songs.length > 0 && (
          <PlayShuffle onPlay={() => play(undefined)} onShuffle={() => play(undefined, true)} />
        )}
        {playlist.status === "ready" && playlist.songs.length === 0 && (
          <Text variant="body" tone="secondary" style={{ paddingTop: CELL * 2 }}>
            {madeForYouEmpty(playlist, strings, language)}
          </Text>
        )}
        {playlist.status === "loading" && !online && (
          <EmptyState
            icon={IconWifiOff}
            title={strings.library.offline}
            message={strings.library.songsNeedNetwork}
          />
        )}
      </View>
    );

  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader />
      {/* The list waits for the first answer, so it opens at its head (no rows to anchor to). */}
      {playlist !== undefined && (
        <SongList
          {...listProps}
          ref={list}
          className="flex-1"
          data={items}
          keyExtractor={keyOf}
          song={source}
          context={context}
          onPlay={(item) => item.type === "song" && play(item.place)}
          onMenu={(item, options) =>
            item.type === "song" && openMixedSongActions(listed(item.entry), options)
          }
          onSongSwipe={(item, shown) =>
            item.type === "song" && runMixedSongSwipe(listed(item.entry), shown)
          }
          contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
          ListHeaderComponent={<CompactTitleHead>{head}</CompactTitleHead>}
        />
      )}
    </View>
  );
}
