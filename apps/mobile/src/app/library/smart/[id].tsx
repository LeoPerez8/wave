import IconDots from "@tabler/icons-react-native/IconDots";
import IconSparkles from "@tabler/icons-react-native/IconSparkles";
import {
  isMadeForYouId,
  largeCoverRadius,
  listDuration,
  madeForYouEmpty,
  madeForYouName,
  madeForYouSummary,
  smartPlayContext,
  type MixedSong,
} from "@wave/core";
import type { SongRow } from "@wave/client";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useState } from "react";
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
  type SmartPlaylist,
} from "@/madeForYou/madeForYou";
import { openSmartPlaylistActions } from "@/madeForYou/SmartPlaylistCards";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { playDiscoverSongs } from "@/playback/actions";
import { SongList } from "@/songs/SongList";
import { mixedSongEntry, openMixedSongActions, runMixedSongSwipe } from "@/songs/mixedSongs";
import type { SongListEntry } from "@/songs/songListSources";

type Listed = MixedSong<never, SongRow>;

/** A row of the page: one of its songs, at its place in the list. */
interface Item {
  readonly song: Listed;
  readonly place: number;
}

const keyOf = (item: Item): string =>
  item.song.source === "library" ? `l${item.song.track.id}` : `s${item.place}`;

const songEntry = (item: Item): SongListEntry => mixedSongEntry(item.song);

/**
 * The smart playlist [id] as the page opened it: worked out once, then kept, so
 * an open page doesn't change by itself (it is worked out again on the next
 * opening). Null when it isn't here today; undefined until first read.
 */
const useOpenedSmartPlaylist = (id: string): SmartPlaylist | null | undefined => {
  const all = useMadeForYou();
  const now = !isMadeForYouId(id)
    ? null
    : all === undefined
      ? undefined
      : (all.find((list) => list.id === id) ?? null);
  const [opened, keep] = useState(now);
  if (opened === undefined && now !== undefined) keep(now);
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
  const items = useMemo(
    (): readonly Item[] => playlist.songs.map((entry, place) => ({ song: entry as Listed, place })),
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
        {playlist.songs.length > 0 && (
          <LineWithActions
            actions={
              <IconButton
                icon={IconDots}
                label={strings.madeForYou.actions}
                opensMenu
                onPress={() => openSmartPlaylistActions(playlist.id, playlist)}
              />
            }
          >
            <Text variant="catalog" tone="secondary" tabular>
              {`${songCount(playlist.songs.length, strings)} · ${
                listDuration(smartDuration(playlist), strings.library) ?? strings.library.minutes(1)
              }`}
            </Text>
          </LineWithActions>
        )}
      </View>
      {playlist.songs.length > 0 ? (
        <PlayShuffle onPlay={() => play(undefined)} onShuffle={() => play(undefined, true)} />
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
