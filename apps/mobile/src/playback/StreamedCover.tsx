import { streamedSongCover } from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";

import { MenuArtwork } from "@/overlay/MenuArtwork";

import type { QueueTrack } from "./queueTracks";
import { useStreamedAlbumCover } from "./streamedAlbumCover";

/** The playing streamed song's cover on its menu, as Now Playing shows it (#2750). */
export function StreamedCover({ track }: { track: QueueTrack }) {
  const album = useStreamedAlbumCover(track);
  const own = track.thumbPath ?? (track.ytSong && streamedSongCover(track.ytSong));
  return (
    <MenuArtwork
      title={track.title}
      uri={artworkUri(album ?? own, "original")}
      palette={track.palette}
    />
  );
}
