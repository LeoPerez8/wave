import { streamedSongCover, ytSongArtist, type YtAlbumSong } from "@wave/core";

import { SongCard } from "@/catalog/cards/SongCard";
import { useLocalisation } from "@/localisation/localisation";
import { ytTrackItem } from "@/playback/mixedItems";
import type { HomeSelection } from "@/selection/useHomeSelection";
import { openYtSongActions } from "@/ytmusic/YtSongActions";

import { startStreamedMagicQueueFrom } from "./magicQueueSection";

/**
 * A playlist's YT Music song on a Magic Queue page: a tap starts a Magic Queue
 * from it, a long press opens its menu. A song stored without a cover shows
 * its video's thumbnail, as playback does (Core's `streamedSongCover`).
 */
export function StreamedTile({
  song,
  size,
  selection,
}: {
  song: YtAlbumSong;
  size: number;
  selection: HomeSelection;
}) {
  const { strings } = useLocalisation();
  const artist = ytSongArtist(song);
  const item = ytTrackItem(song as import("@/native/waveYtMusic").NativeYtSong);
  return (
    <SongCard
      overlay="compact"
      identity={{ title: song.title, artist, videoId: song.videoId, album: song.album }}
      title={song.title}
      artist={artist}
      artworkUri={streamedSongCover(song)}
      size={size}
      label={strings.discover.startMagicQueue(song.title, artist, song.album)}
      checked={selection.selecting ? selection.isChecked(item) : undefined}
      onPress={() =>
        selection.selecting ? selection.toggle(item) : startStreamedMagicQueueFrom(song, "home")
      }
      onLongPress={
        selection.selecting
          ? undefined
          : () =>
              openYtSongActions(song, {
                onSelect: selection.enabled ? () => selection.start(item) : undefined,
              })
      }
    />
  );
}
