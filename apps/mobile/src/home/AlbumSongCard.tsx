import { useMemo } from "react";
import {
  ytTrackId,
  type HomeCardShape,
  type KeptYtAlbumSongCounts,
  type YtAlbumSong,
} from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";
import type { PlayedAlbum } from "@wave/client/db/playedEntities";
import type { AlbumSongCount } from "@wave/client/db/songOrder";
import type { SongRow } from "@wave/client";

import { COVER_ROW_TILE } from "@/catalog/CoverRow";
import { ArtworkRow } from "@/search/ArtworkRow";
import { SongCard } from "@/catalog/cards/SongCard";
import { useAlbumSongCounts } from "@/library/hooks";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { showToast } from "@/overlay/toast";
import { playPlaylist, playSongs } from "@/playback/actions";
import { openTrackActions } from "@/playback/ActionsMenu";
import { trackItem, ytTrackItem, type MixedItem } from "@/playback/mixedItems";
import type { HomeSelection } from "@/selection/useHomeSelection";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { openYtSongActions } from "@/ytmusic/YtSongActions";

import { useYtAlbumSongCounts } from "./ytAlbumSongCounts";

/**
 * One-song albums on Home (#1637, #1638): an album holding one song shows as
 * that song (Core's `homeCardsShown`). These are the app's halves of the
 * rule: what each card is to it, and the song card an album becomes.
 */

/** A Library album's song count, and its song when it holds one: read for those that may. */
export type AlbumSongCounts = ReadonlyMap<number, AlbumSongCount>;

/** The song counts a shelf of played albums has: its Library albums' and its YT Music albums'. */
export interface PlayedAlbumCounts {
  readonly library: AlbumSongCounts;
  readonly yt: KeptYtAlbumSongCounts;
}

/** A song a one-song album becomes: a Library song, or a streamed one from a YT Music album. */
export type HomeSong = SongRow | YtAlbumSong;

const streamed = (song: HomeSong): song is YtAlbumSong => "videoId" in song;

/** Tells songs apart across a section: a Library song by its id, a streamed one by its video. */
export const homeSongKey = (
  song: { readonly id: number } | { readonly videoId: string },
): string => ("videoId" in song ? ytTrackId(song.videoId) : String(song.id));

/** What [song] is to selection. */
export const homeSongItem = (song: HomeSong): MixedItem =>
  streamed(song) ? ytTrackItem(song as NativeYtSong) : trackItem(song);

/**
 * What a YT Music album with page [browseId] is to the rule: its count and
 * song once read ([yt]), else unknown. One with no page id stays an album:
 * finding it would cost a search.
 */
export const ytAlbumShape = (
  browseId: string | null | undefined,
  yt: KeptYtAlbumSongCounts,
): HomeCardShape<YtAlbumSong> => {
  const read = browseId ? yt[browseId] : undefined;
  return { kind: "album", songCount: read?.songCount, song: read?.song ?? undefined };
};

/**
 * What [album] is to the rule: a Library album with its own song count and
 * the song [counts] read for it; a YT Music album with the count its page gave.
 */
export const playedAlbumShape = (
  album: PlayedAlbum,
  counts: PlayedAlbumCounts,
): HomeCardShape<HomeSong> =>
  "online" in album
    ? ytAlbumShape(album.albumId, counts.yt)
    : { kind: "album", songCount: album.trackCount, song: counts.library.get(album.id)?.song };

/**
 * The song counts of [albums] that may hold one song: Library albums of one
 * song, and YT Music albums with a page (read once, then kept), so a Home of
 * full Library albums asks the Library nothing.
 */
export const usePlayedAlbumSongCounts = (albums: readonly PlayedAlbum[]): PlayedAlbumCounts => {
  const library = useAlbumSongCounts(
    albums.flatMap((album) => ("online" in album || album.trackCount !== 1 ? [] : [album.id])),
  );
  const yt = useYtAlbumSongCounts(
    albums.flatMap((album) => ("online" in album && album.albumId ? [album.albumId] : [])),
  );
  return useMemo(() => ({ library, yt }), [library, yt]);
};

/** What a one-song album's card is given: its [song], what follows its artist, and Home's selection. */
interface AlbumSongCardProps {
  row?: boolean;
  shortcut?: boolean | undefined;
  song: HomeSong;
  /** Follows the artist (Most played albums' plays). */
  detail?: string | undefined;
  /** The cover's width: the shelf's tile (`COVER_ROW_TILE` unless given). */
  size?: number | undefined;
  /** Space between the cover and its caption: the card's own unless given. */
  captionTop?: number | undefined;
  selection?: HomeSelection | undefined;
}

/**
 * A one-song album shown as its [song]: a song card whose tap plays the song
 * from its album (its Library album, or its YT Music album streaming), whose
 * long press opens the song's menu, and which selection checks as the song.
 * A streamed song with YT Music off shows unavailable, without its remote
 * cover, and a tap says why. Only a streamed song follows the YT Music
 * setting, so a Library song's card costs nothing more.
 */
export function AlbumSongCard(props: AlbumSongCardProps) {
  return streamed(props.song) ? <StreamedAlbumSongCard {...props} /> : albumSongTile(props, true);
}

function StreamedAlbumSongCard(props: AlbumSongCardProps) {
  return albumSongTile(props, useYtMusicEnabled());
}

/** The card itself: no hooks, so a Library song's renders in [AlbumSongCard]'s place. */
const albumSongTile = (
  { row, shortcut, song, detail, size = COVER_ROW_TILE, captionTop, selection }: AlbumSongCardProps,
  ytMusic: boolean,
) => {
  const active = selection?.enabled ? selection : undefined;
  const selecting = active?.selecting ?? false;
  const item = homeSongItem(song);
  const onSelect = active === undefined ? undefined : () => active.start(item);
  const artist = [streamed(song) ? song.artists.join(", ") : song.artist, detail]
    .filter(Boolean)
    .join(" · ");
  const actions = {
    title: song.title,
    artworkUri: streamed(song)
      ? ytMusic
        ? (song.artworkUrl ?? undefined)
        : undefined
      : artworkUri(song, "medium"),
    unavailable: !ytMusic,
    checked: selecting ? active!.isChecked(item) : undefined,
    onPress: () => {
      if (selecting) active!.toggle(item);
      else if (streamed(song))
        void playPlaylist([{ source: "stream", song }], 0, {
          kind: "ytAlbum",
          id: song.albumId ?? "",
        }).then((notice) => {
          if (notice !== null) void showToast(notice);
        });
      else void playSongs([song], 0, { kind: "album", id: String(song.albumId) });
    },
    onLongPress: selecting
      ? undefined
      : streamed(song)
        ? () => openYtSongActions(song as NativeYtSong, { onSelect })
        : () => openTrackActions(song, { onSelect }),
  };
  if (row) return <ArtworkRow {...actions} detail={artist} />;
  return (
    <SongCard
      {...actions}
      shortcut={shortcut}
      identity={
        streamed(song)
          ? {
              title: song.title,
              artist: song.artists.join(", "),
              videoId: song.videoId,
              album: song.album,
            }
          : song
      }
      artist={artist}
      size={size}
      captionTop={captionTop}
    />
  );
};
