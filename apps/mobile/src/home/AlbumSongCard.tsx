import { ytTrackId, type HomeCardShape } from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";
import type { PlayedAlbum } from "@wave/client/db/playedEntities";
import type { AlbumSongCount } from "@wave/client/db/songOrder";
import type { SongRow } from "@wave/client";

import { COVER_ROW_TILE } from "@/catalog/CoverRow";
import { SongCard } from "@/catalog/cards/SongCard";
import { useAlbumSongCounts } from "@/library/hooks";
import { playSongs } from "@/playback/actions";
import { openTrackActions } from "@/playback/ActionsMenu";
import { trackItem } from "@/playback/mixedItems";
import type { HomeSelection } from "@/selection/useHomeSelection";

/**
 * One-song albums on Home (#1637): a Library album holding one song shows as
 * that song (Core's `homeCardsShown`). These are the app's halves of the
 * rule: what each card is to it, and the song card an album becomes.
 */

/** A Library album's song count, and its song when it holds one: read for those that may. */
export type AlbumSongCounts = ReadonlyMap<number, AlbumSongCount>;

/** Tells songs apart across a section: a Library song by its id, a streamed one by its video. */
export const homeSongKey = (
  song: { readonly id: number } | { readonly videoId: string },
): string => ("videoId" in song ? ytTrackId(song.videoId) : String(song.id));

/**
 * What [album] is to the rule: a Library album with its own song count and
 * the song [counts] read for it; a YT Music album's count isn't known (#1638).
 */
export const playedAlbumShape = (
  album: PlayedAlbum,
  counts: AlbumSongCounts,
): HomeCardShape<SongRow> =>
  "online" in album
    ? { kind: "album", songCount: undefined, song: undefined }
    : { kind: "album", songCount: album.trackCount, song: counts.get(album.id)?.song };

/**
 * The song counts of [albums]' Library albums that may hold one song: only
 * those are read, so a Home of full albums asks the Library nothing.
 */
export const usePlayedAlbumSongCounts = (albums: readonly PlayedAlbum[]): AlbumSongCounts =>
  useAlbumSongCounts(
    albums.flatMap((album) => ("online" in album || album.trackCount !== 1 ? [] : [album.id])),
  );

/**
 * A one-song album shown as its [song]: a song card whose tap plays the song
 * from its album, whose long press opens the song's menu, and which selection
 * checks as the song. [detail] follows the artist (Most played albums' plays).
 */
export function AlbumSongCard({
  song,
  detail,
  selection,
}: {
  song: SongRow;
  detail?: string | undefined;
  selection?: HomeSelection | undefined;
}) {
  const active = selection?.enabled ? selection : undefined;
  const selecting = active?.selecting ?? false;
  const item = trackItem(song);
  return (
    <SongCard
      title={song.title}
      artist={[song.artist, detail].filter(Boolean).join(" · ")}
      artworkUri={artworkUri(song, "medium")}
      size={COVER_ROW_TILE}
      checked={selecting ? active!.isChecked(item) : undefined}
      onPress={() => {
        if (selecting) active!.toggle(item);
        else void playSongs([song], 0, { kind: "album", id: String(song.albumId) });
      }}
      onLongPress={
        selecting
          ? undefined
          : () =>
              openTrackActions(song, {
                onSelect: active === undefined ? undefined : () => active.start(item),
              })
      }
    />
  );
}
