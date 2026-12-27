import { useSyncExternalStore } from "react";
import { streamedSongCover, ytTrackId } from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";

import { MenuArtwork } from "@/overlay/MenuArtwork";

import { queueTracks, type QueueTrack } from "./queueTracks";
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

/** Use the queue's colours as they arrive, or the matching Library cover's saved palette.
 * Reading a palette never downloads the remote image a second time. */
export function StreamedMenuCover({
  title,
  videoId,
  uri,
  libraryPath,
}: {
  title: string;
  videoId: string;
  uri: string | undefined;
  libraryPath: string | null;
}) {
  const id = ytTrackId(videoId);
  const palette = useSyncExternalStore(queueTracks.subscribe, () =>
    uri === undefined ? null : (queueTracks.get().get(id)?.palette ?? null),
  );
  return (
    <MenuArtwork
      title={title}
      uri={uri}
      palette={palette}
      path={uri !== undefined && palette === null ? libraryPath : null}
    />
  );
}
