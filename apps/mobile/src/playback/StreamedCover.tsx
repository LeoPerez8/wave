import { RADIUS, streamedSongCover } from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";

import { Artwork } from "@/catalog/Artwork";

import type { QueueTrack } from "./queueTracks";
import { useStreamedAlbumCover } from "./streamedAlbumCover";

/** The playing streamed song's cover on its menu, as Now Playing shows it (#2750). */
export function StreamedCover({ track, size }: { track: QueueTrack; size: number }) {
  const album = useStreamedAlbumCover(track);
  const own = track.thumbPath ?? (track.ytSong && streamedSongCover(track.ytSong));
  return <Artwork uri={artworkUri(album ?? own, "original")} size={size} radius={RADIUS.badge} />;
}
