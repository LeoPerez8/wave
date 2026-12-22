import { useLocalSearchParams } from "expo-router";

import { AlbumPage } from "@/catalog/AlbumPage";
import { useYtAlbumPage } from "@/ytmusic/ytAlbumPage";

/**
 * A YT Music album opened from Search, an artist page or a song's menu: the Album page every
 * album opens on, filled by YouTube Music's reader (`useYtAlbumPage`).
 */
export default function YtAlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AlbumPage model={useYtAlbumPage(id ?? "")} />;
}
