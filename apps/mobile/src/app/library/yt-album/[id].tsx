import { useScreenContent } from "@/lib/screenTiming";
import { useLocalSearchParams } from "expo-router";
import { useMemo } from "react";

import { useYtListHead } from "@/ytmusic/routes";
import { useYtListPage, YtSongList } from "@/ytmusic/YtSongList";

/**
 * A YT Music album opened from Search, an artist page or a song's menu (its
 * `MPREb_…` page, read as a download reads it), drawn as a Library album is: its back cover
 * (`AlbumBackCover`), with Download for the whole album and its progress, then its songs by
 * number, one line each when credited as the album.
 */
export default function YtAlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const browseId = id ?? "";
  const known = useYtListHead("yt-album", browseId);
  useScreenContent(true);
  const { load, retry } = useYtListPage("yt-album", browseId);
  const context = useMemo(() => ({ kind: "ytAlbum", id: browseId }) as const, [browseId]);
  return (
    <YtSongList
      known={known}
      load={load}
      onRetry={retry}
      context={context}
      numbered
      album
      albumDownload="album"
    />
  );
}
