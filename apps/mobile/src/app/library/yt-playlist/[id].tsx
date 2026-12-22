import { useLocalSearchParams } from "expo-router";

import { PlaylistPage } from "@/catalog/PlaylistPage";
import { useYtPlaylistPage } from "@/ytmusic/ytPlaylistPage";

/** A YT Music playlist, on the Playlist page every playlist has. */
export default function YtPlaylistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PlaylistPage model={useYtPlaylistPage(id ?? "")} />;
}
