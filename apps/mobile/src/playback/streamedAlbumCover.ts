import { streamedSongCover } from "@wave/core";

import { useSongArtwork } from "@/catalog/songArtwork";

import type { QueueTrack } from "./queueTracks";

/**
 * The square cover of the album a streamed song's video is filed under (#2451), for Now Playing
 * and its menu; null until it is found, for a Library song's [track], and with none.
 */
export const useStreamedAlbumCover = (track: QueueTrack | null): string | null => {
  const cover = track?.ytSong === undefined ? undefined : streamedSongCover(track.ytSong);
  const found = useSongArtwork(
    cover,
    track === null
      ? undefined
      : {
          title: track.title,
          artist: track.artist,
          album: track.album,
          videoId: track.ytSong?.videoId,
        },
    1200,
  );
  return found && found !== cover ? found : null;
};
