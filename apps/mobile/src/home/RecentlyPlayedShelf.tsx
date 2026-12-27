import { useMemo, useState } from "react";
import { Effect } from "effect";
import { View, useWindowDimensions } from "react-native";
import {
  homeCardsShown,
  isMadeForYouId,
  madeForYouName,
  mixReplayContext,
  RECENT_SONG_PLAY_CONTEXT,
  streamedSongCover,
  type HomeCardShape,
  type MadeForYouId,
  type PlayContext,
  type QueueContext,
} from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";
import type { RecentlyPlayedEntry, RecentSong } from "@wave/client/db/recentlyPlayed";

import { TitledSection } from "@/catalog/TitledSection";
import { CarouselPageDots, MagicQueueCarousel } from "./MagicQueueCarousel";
import { CELL, grid } from "@/catalog/grid";
import { PlaylistCard } from "@/catalog/cards/PlaylistCard";
import { SongCard } from "@/catalog/cards/SongCard";
import { LibraryStore } from "@/library/LibraryStore";
import { openPlaylist } from "@/library/routes";
import { appRuntime } from "@/library/runtime";
import { songCount } from "@/library/TrackList";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { useSmartCaption } from "@/madeForYou/smartRules";
import { useSmartPlaylistCard } from "@/madeForYou/madeForYou";
import { openSmartPlaylist } from "@/madeForYou/routes";
import { openSmartPlaylistActions } from "@/madeForYou/SmartPlaylistCards";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { showError } from "@/overlay/alert";
import { openSelectOnlyMenu } from "@/overlay/selectOnlyMenu";
import { showToast } from "@/overlay/toast";
import { openOnlineAlbumActions } from "@/stats/onlineAlbumActions";
import { menuLongPress } from "@/motion/menuLongPress";
import { playPlaylist } from "@/playback/actions";
import {
  openAlbumActions,
  openArtistActions,
  openPlaylistActions,
  openTrackActions,
} from "@/playback/ActionsMenu";
import {
  albumItem,
  artistItem,
  onlineAlbumItem,
  playlistItem,
  trackItem,
  ytTrackItem,
  type MixedItem,
} from "@/playback/mixedItems";
import { type HomeSelection, useHomeTiles } from "@/selection/useHomeSelection";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { PlayedAlbumCard, PlayedArtistCard } from "@/stats/PlayedEntityViews";
import { openYtPlaylist, type YtListHead } from "@/ytmusic/routes";
import { openYtSongActions } from "@/ytmusic/YtSongActions";
import { keptYtPlaylistHead } from "@/ytmusic/ytPlaylistHeads";

import {
  AlbumSongCard,
  homeSongKey,
  playedAlbumShape,
  usePlayedAlbumSongCounts,
  type PlayedAlbumCounts,
} from "./AlbumSongCard";

const NO_COVERS: readonly string[] = [];

const streamed = (song: RecentSong): song is Extract<RecentSong, { videoId: string }> =>
  "videoId" in song;

const songArtist = (song: RecentSong): string =>
  streamed(song) ? song.artists.join(", ") : song.artist;

const songCover = (song: RecentSong | null): string | undefined =>
  song === null ? undefined : streamed(song) ? streamedSongCover(song) : artworkUri(song, "medium");

const songItem = (song: RecentSong): MixedItem =>
  streamed(song) ? ytTrackItem(song as NativeYtSong) : trackItem(song);

/** Whether [song] can't play now: it streams, and YT Music is off. Its remote cover isn't asked for either. */
const unplayable = (song: RecentSong | null, ytMusic: boolean): boolean =>
  !ytMusic && song !== null && streamed(song);

/**
 * Plays [songs] from the top under [context], a streamed one streaming, a missing one left out.
 * When nothing can play, a toast says why.
 */
const playRecent = async (songs: readonly RecentSong[], context: QueueContext): Promise<void> => {
  const notice = await playPlaylist(
    songs.map((song) =>
      streamed(song) ? { source: "stream", song } : { source: "library", track: song },
    ),
    0,
    context,
  );
  if (notice !== null) void showToast(notice);
};

/** Plays the mix [context] again: the songs played in it, under its replay context. */
const playMixAgain = async (context: PlayContext): Promise<void> => {
  try {
    const songs = await appRuntime.runPromise(
      Effect.flatMap(LibraryStore, (store) => store.contextSongs(context)),
    );
    if (songs.length > 0) await playRecent(songs, mixReplayContext(context));
  } catch (error) {
    await showError(currentLocalisation().strings.home.recentlyPlayed.playAgainFailed, error);
  }
};

/** The head a YouTube Music playlist's card shows and opens with: as its page was last read, or its word and latest song's cover. */
const ytPlaylistHead = (id: string, song: RecentSong | null, fallback: string): YtListHead =>
  keptYtPlaylistHead(id) ?? { title: fallback, line: "", artworkUrl: songCover(song) ?? null };

/** What a card can be selected as, if anything (a streamed-only artist or a mix can't). */
const entryItem = (entry: RecentlyPlayedEntry, fallback: string): MixedItem | undefined => {
  switch (entry.kind) {
    case "playlist":
      return playlistItem(entry.playlist);
    case "ytPlaylist": {
      const id = entry.context.id ?? "";
      const head = ytPlaylistHead(id, entry.song, fallback);
      return {
        kind: "ytPlaylist",
        item: { playlistId: id, title: head.title, author: head.line, artworkUrl: head.artworkUrl },
      };
    }
    case "album":
      return "online" in entry.album ? onlineAlbumItem(entry.album) : albumItem(entry.album);
    case "song":
      return songItem(entry.song);
    case "artist":
      return "online" in entry.artist ? undefined : artistItem(entry.artist);
    default:
      return undefined;
  }
};

/** What [entry] is to Core's `homeCardsShown`: an album, a song, or neither. */
const entryShape = (
  entry: RecentlyPlayedEntry,
  counts: PlayedAlbumCounts,
): HomeCardShape<RecentSong> =>
  entry.kind === "album"
    ? playedAlbumShape(entry.album, counts)
    : entry.kind === "song"
      ? { kind: "song", song: entry.song }
      : { kind: "other" };

const entryKey = (entry: RecentlyPlayedEntry): string =>
  `${entry.context.kind}:${entry.context.id ?? ""}`;

/**
 * A smart playlist played from: its full name (`madeForYouName`) and today's
 * mosaic and rule summary, from the smart playlists worked out for every screen
 * (`useSmartPlaylistCard`; Home's snapshot's at a cold start), Home card or not. One with no songs today has no mosaic, and
 * opens the page that says it isn't here today. A tap opens its page, a long
 * press its menu; while selecting, it can't be picked, like a mix.
 */
function SmartPlaylistRecentCard({ id, selecting }: { id: MadeForYouId; selecting: boolean }) {
  const { strings } = useLocalisation();
  const today = useSmartPlaylistCard(id);
  const caption = useSmartCaption();
  return (
    <PlaylistCard
      name={madeForYouName(id, strings)}
      detail={caption(id)}
      paths={today?.paths ?? NO_COVERS}
      size={grid.rowCover}
      shortcut
      onPress={() => {
        if (!selecting) openSmartPlaylist(id);
      }}
      onLongPress={selecting ? undefined : menuLongPress(() => openSmartPlaylistActions(id))}
    />
  );
}

/**
 * Recently played: one card per place played from, the latest first (Core's
 * `recentlyPlayedContexts`), six shortcuts per page. A playlist,
 * album, artist or smart playlist card opens its page; a song's card plays
 * the song; a mix's plays it again. Each long-press opens the menu its kind has elsewhere. A
 * Library or YT Music album holding one song shows as that song, once (Core's `homeCardsShown`).
 * With YT Music off, a streamed song's card and a mix's whose latest song streams are dimmed, and
 * a tap that plays nothing says why.
 */
export function RecentlyPlayedShelf({
  title,
  entries,
  selection,
}: {
  title: string;
  entries: readonly RecentlyPlayedEntry[];
  selection?: HomeSelection | undefined;
}) {
  const { strings } = useLocalisation();
  const words = strings.home.recentlyPlayed;
  const ytMusic = useYtMusicEnabled();
  const active = selection?.enabled ? selection : undefined;
  const selecting = active?.selecting ?? false;
  const albums = useMemo(
    () => entries.flatMap((entry) => (entry.kind === "album" ? [entry.album] : [])),
    [entries],
  );
  const counts = usePlayedAlbumSongCounts(albums);
  const shown = useMemo(
    () => homeCardsShown(entries, (entry) => entryShape(entry, counts), homeSongKey),
    [entries, counts],
  );
  const items = useMemo(
    () =>
      shown.map((card) =>
        card.kind === "song" ? songItem(card.song) : entryItem(card.card, words.playlist),
      ),
    [shown, words.playlist],
  );
  const tiles = useMemo(() => items.filter((item) => item !== undefined), [items]);
  useHomeTiles(active, tiles);
  const checked = (item: MixedItem | undefined): boolean | undefined =>
    selecting && item !== undefined ? active!.isChecked(item) : undefined;
  const press = (item: MixedItem | undefined, open: () => void) => () => {
    if (!selecting) open();
    else if (item !== undefined) active!.toggle(item);
  };
  const select = (item: MixedItem | undefined): (() => void) | undefined =>
    active === undefined || item === undefined ? undefined : () => active.start(item);
  const { width } = useWindowDimensions();
  const pageWidth = width - grid.margin * 2;
  const shortcuts = shown.map((card, place) => {
    const entry = card.card;
    const item = items[place];
    const key = entryKey(entry);
    if (card.kind === "song")
      return (
        <View key={key}>
          <AlbumSongCard shortcut size={grid.rowCover} song={card.song} selection={active} />
        </View>
      );
    switch (entry.kind) {
      case "playlist": {
        const { playlist } = entry;
        return (
          <PlaylistCard
            key={key}
            name={playlist.name}
            detail={songCount(playlist.trackCount, strings)}
            paths={playlist.thumbPaths}
            size={grid.rowCover}
            shortcut
            checked={checked(item)}
            onPress={press(item, () => openPlaylist(playlist.id, playlist))}
            onLongPress={
              selecting
                ? undefined
                : menuLongPress(() => openPlaylistActions(playlist, { onSelect: select(item) }))
            }
          />
        );
      }
      case "ytPlaylist": {
        const id = entry.context.id ?? "";
        const head = ytPlaylistHead(id, entry.song, words.playlist);
        const onSelect = select(item);
        return (
          <PlaylistCard
            key={key}
            name={head.title}
            detail={head.line}
            label={head.line === "" ? head.title : undefined}
            paths={head.artworkUrl === null ? NO_COVERS : [head.artworkUrl]}
            size={grid.rowCover}
            shortcut
            checked={checked(item)}
            onPress={press(item, () => openYtPlaylist(id, head, { read: false }))}
            onLongPress={
              selecting || onSelect === undefined
                ? undefined
                : menuLongPress(() =>
                    openSelectOnlyMenu(head.title, strings.itemActions.labels.select, onSelect),
                  )
            }
          />
        );
      }
      case "album": {
        const { album } = entry;
        const onSelect = select(item);
        return (
          <View key={key}>
            <PlayedAlbumCard
              album={album}
              size={grid.rowCover}
              shortcut
              selecting={selecting}
              checked={checked(item)}
              onPress={selecting ? press(item, () => undefined) : undefined}
              onLongPress={
                selecting
                  ? undefined
                  : menuLongPress(() =>
                      "online" in album
                        ? openOnlineAlbumActions(album, { onSelect })
                        : openAlbumActions(album, { onSelect }),
                    )
              }
            />
          </View>
        );
      }
      case "artist": {
        const { artist } = entry;
        const onSelect = select(item);
        return (
          <View key={key}>
            <PlayedArtistCard
              artist={artist}
              size={grid.rowCover}
              shortcut
              selecting={selecting}
              checked={checked(item)}
              onPress={selecting ? press(item, () => undefined) : undefined}
              onLongPress={
                selecting || "online" in artist || onSelect === undefined
                  ? undefined
                  : menuLongPress(() => openArtistActions(artist, { onSelect }))
              }
            />
          </View>
        );
      }
      case "song": {
        const { song } = entry;
        const unavailable = unplayable(song, ytMusic);
        const context = { kind: RECENT_SONG_PLAY_CONTEXT, id: entry.context.id } as const;
        return (
          <View key={key}>
            <SongCard
              title={song.title}
              artist={songArtist(song)}
              identity={
                streamed(song)
                  ? {
                      title: song.title,
                      artist: songArtist(song),
                      videoId: song.videoId,
                      album: song.album,
                    }
                  : song
              }
              artworkUri={unavailable ? undefined : songCover(song)}
              size={grid.rowCover}
              shortcut
              unavailable={unavailable}
              checked={checked(item)}
              onPress={press(item, () => void playRecent([song], context))}
              onLongPress={
                selecting
                  ? undefined
                  : streamed(song)
                    ? () => openYtSongActions(song as NativeYtSong, { onSelect: select(item) })
                    : () => openTrackActions(song, { onSelect: select(item) })
              }
            />
          </View>
        );
      }
      case "smart": {
        const id = entry.context.id ?? "";
        return isMadeForYouId(id) ? (
          <SmartPlaylistRecentCard key={key} id={id} selecting={selecting} />
        ) : null;
      }
      case "mix": {
        const unavailable = unplayable(entry.song, ytMusic);
        const name = words.mixes[entry.context.kind] ?? words.mixes.mix!;
        return (
          <View key={key}>
            <SongCard
              title={name}
              artist={entry.song === null ? "" : entry.song.title}
              artworkUri={unavailable ? undefined : songCover(entry.song)}
              size={grid.rowCover}
              shortcut
              label={words.playAgain(name)}
              unavailable={selecting || unavailable}
              onPress={() => {
                if (!selecting) void playMixAgain(entry.context);
              }}
            />
          </View>
        );
      }
    }
  });
  const [page, setPage] = useState(0);
  const pages = Array.from({ length: Math.ceil(shortcuts.length / 6) }, (_, place) => ({
    key: String(place),
    content: (
      <View
        key={place}
        className="flex-row flex-wrap content-start"
        style={{ width: pageWidth, gap: CELL }}
      >
        {shortcuts.slice(place * 6, place * 6 + 6).map((child) => (
          <View key={child?.key} style={{ width: (pageWidth - CELL) / 2 }}>
            {child}
          </View>
        ))}
      </View>
    ),
  }));
  if (!pages.length) return null;
  const index = Math.min(page, pages.length - 1);
  if (page !== index) setPage(index);
  return (
    <TitledSection
      title={title}
      selecting={selecting}
      control={
        pages.length > 1 ? (
          <CarouselPageDots count={pages.length} index={index} label={title} onIndex={setPage} />
        ) : null
      }
    >
      {pages.length === 1 ? (
        pages[0]!.content
      ) : (
        <MagicQueueCarousel pages={pages} index={index} onIndex={setPage} width={pageWidth} />
      )}
    </TitledSection>
  );
}
