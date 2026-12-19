import IconDots from "@tabler/icons-react-native/IconDots";
import IconSparkles from "@tabler/icons-react-native/IconSparkles";
import IconWifiOff from "@tabler/icons-react-native/IconWifiOff";
import {
  isMadeForYouId,
  largeCoverRadius,
  listDuration,
  madeForYouEmpty,
  madeForYouName,
  madeForYouNeedsYouTubeMusic,
  madeForYouSummary,
  smartPlayContext,
  type MixedSong,
} from "@wave/core";
import type { SongRow } from "@wave/client";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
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
  pageMosaic,
  smartDuration,
  useMadeForYou,
  type SmartEntry,
  type SmartPlaylist,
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

type Listed = MixedSong<NativeYtSong, SongRow>;

/** A row of the page: one of its songs, at its place in the list. */
interface Item {
  readonly entry: SmartEntry;
  readonly song: Listed;
  readonly place: number;
}

const keyOf = (item: Item): string =>
  item.song.source === "library" ? `l${item.song.track.id}` : `s${item.song.song.videoId}`;

const listed = (entry: SmartEntry): Listed =>
  entry.source === "library"
    ? { source: "library", track: entry.track }
    : { source: "stream", song: entry.song };

/**
 * A row's look: Global top's rows lead with their chart place. A YouTube Music
 * song is greyed and does nothing on a tap while it can't play (offline, YT
 * Music off), as in any list mixing the Library's songs with streams.
 */
const songEntry = (item: Item): SongListEntry =>
  mixedSongEntry(
    item.song,
    item.entry.position === undefined
      ? undefined
      : { leading: { kind: "rankedCover", number: item.entry.position } },
    true,
  );

const useOnline = (): boolean =>
  useSyncExternalStore(subscribeConnectivity, () => connectivityNow().online);

/**
 * The smart playlist [id] as the page opened it: worked out once, then kept, so
 * an open page doesn't change by itself (it is worked out again on the next
 * opening). One opened before its first fetch (Global top's chart) takes the
 * list once it comes. Null when it isn't here today (or needs YT Music while
 * it's off); undefined until first read.
 */
const useOpenedSmartPlaylist = (id: string): SmartPlaylist | null | undefined => {
  const all = useMadeForYou();
  const ytMusic = useYtMusicEnabled();
  // Global top with YT Music off isn't here: it has no songs to show then.
  const now =
    !isMadeForYouId(id) || (!ytMusic && madeForYouNeedsYouTubeMusic(id))
      ? null
      : all === undefined
        ? undefined
        : (all.find((list) => list.id === id) ?? null);
  const [opened, keep] = useState(now);
  const waiting = opened === undefined || opened?.status === "loading";
  if (waiting && now !== undefined && now !== opened) keep(now);
  return opened === undefined ? now : opened;
};

/**
 * A smart playlist of Made for you: its mosaic, name, a ✦ line saying where its
 * songs come from, the usual count line, Play and Shuffle, then its songs in
 * the rule's order. Its ⋯ at the count line's end opens its menu (Play Next,
 * Add to Queue, Show in Playlists). Play only: no sort, no Add Songs, no edit
 * mode, no drag, no swipe to remove; a song's long press has the usual song menu, without
 * Remove from Playlist. Empty, it shows only its name, the line and Core's
 * sentence saying why, with no cover. Playing records the playlist's context
 * and queues the list as the page shows it.
 */
export default function SmartPlaylistScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const { strings } = useLocalisation();
  const playlist = useOpenedSmartPlaylist(id);
  return (
    <CompactTitleFrame title={playlist ? madeForYouName(playlist.id, strings) : undefined}>
      <SmartPlaylistPage playlist={playlist} />
    </CompactTitleFrame>
  );
}

function SmartPlaylistPage({ playlist }: { playlist: SmartPlaylist | null | undefined }) {
  const { strings } = useLocalisation();
  useScreenContent(playlist !== undefined);
  if (playlist === undefined) return <View className="flex-1 bg-background" />;
  if (playlist === null)
    return (
      <View className="flex-1 bg-background">
        <ScreenHeader />
        <EmptyState
          icon={IconSparkles}
          title={strings.madeForYou.gone.title}
          message={strings.madeForYou.gone.message}
        />
      </View>
    );
  return <SmartPlaylistSongs playlist={playlist} />;
}

function SmartPlaylistSongs({ playlist }: { playlist: SmartPlaylist }) {
  const { strings } = useLocalisation();
  const { width } = useWindowDimensions();
  const bottomInset = useChromeInset();
  const { list, listProps } = useCompactTitleTopList();
  const online = useOnline();
  const ytMusic = useYtMusicEnabled();
  const items = useMemo(
    (): readonly Item[] =>
      playlist.songs.map((entry, place) => ({ entry, song: listed(entry), place })),
    [playlist],
  );
  const songs = useMemo(() => items.map((item) => item.song), [items]);
  const context = useMemo(() => smartPlayContext(playlist.id), [playlist]);
  // The queue is the list as the page shows it: playing freezes it.
  const play = useCallback(
    (start: number | undefined, shuffle = false) =>
      void playDiscoverSongs(songs, start, context, { shuffle }),
    [songs, context],
  );

  const cover = width - grid.margin * 2;
  const loading = playlist.status === "loading";
  const files = playlist.songs.filter((entry) => entry.source === "library").length;
  // Offline, a playlist that streams some songs says only its Library's play.
  const offlineLine =
    !online && ytMusic && files < playlist.songs.length
      ? strings.madeForYou.offlineCount(files)
      : null;
  const countLine = loading
    ? strings.madeForYou.loading.globalTop
    : playlist.songs.length > 0
      ? `${songCount(playlist.songs.length, strings)} · ${
          listDuration(smartDuration(playlist), strings.library) ?? strings.library.minutes(1)
        }`
      : null;
  const head = (
    <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
      {playlist.songs.length > 0 && (
        <Mosaic paths={pageMosaic(playlist)} size={cover} radius={largeCoverRadius(cover)} />
      )}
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
          {madeForYouSummary(playlist.id, strings)}
        </Text>
        {countLine !== null && (
          <LineWithActions
            actions={
              playlist.songs.length > 0 ? (
                <IconButton
                  icon={IconDots}
                  label={strings.madeForYou.actions}
                  opensMenu
                  onPress={() => openSmartPlaylistActions(playlist.id, playlist)}
                />
              ) : null
            }
          >
            <Text variant="catalog" tone="secondary" tabular>
              {countLine}
            </Text>
          </LineWithActions>
        )}
        {offlineLine !== null && (
          <Text variant="footnote" tone="secondary">
            {offlineLine}
          </Text>
        )}
      </View>
      {playlist.songs.length > 0 ? (
        <PlayShuffle onPlay={() => play(undefined)} onShuffle={() => play(undefined, true)} />
      ) : loading ? (
        // Nothing kept yet: offline, the usual no-connection message; else the count line waits.
        !online && (
          <EmptyState
            icon={IconWifiOff}
            title={strings.library.offline}
            message={strings.library.songsNeedNetwork}
          />
        )
      ) : (
        <Text variant="body" tone="secondary">
          {madeForYouEmpty(playlist.id, strings)}
        </Text>
      )}
    </View>
  );

  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader />
      <SongList
        {...listProps}
        ref={list}
        className="flex-1"
        data={items}
        keyExtractor={keyOf}
        song={songEntry}
        context={context}
        onPlay={(item) => play(item.place)}
        onMenu={(item, options) => openMixedSongActions(item.song, options)}
        onSongSwipe={(item, shown) => runMixedSongSwipe(item.song, shown)}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
        ListHeaderComponent={<CompactTitleHead>{head}</CompactTitleHead>}
      />
    </View>
  );
}
