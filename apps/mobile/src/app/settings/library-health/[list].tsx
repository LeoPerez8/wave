import { useLocalSearchParams } from "expo-router";

import { LibraryHealthList } from "@/settings/LibraryHealthList";
import { LibraryHealthVideos } from "@/settings/LibraryHealthVideos";
import { PlaylistHealthList } from "@/settings/PlaylistHealthList";

const LISTS = ["cover", "genre", "lyrics", "place", "left"] as const;
const PLAYLIST_LISTS = ["not-found", "unavailable", "repeated", "online-only", "swapped"] as const;

/**
 * Library Health › a problem's list (No Cover, No Genre, No Lyrics, No Year or Track, Music
 * Videos), Left as Is, a Playlists row's list, or Swapped Automatically.
 */
export default function LibraryHealthListScreen() {
  const { list } = useLocalSearchParams<{ list: string }>();
  if (list === "videos") return <LibraryHealthVideos />;
  const playlistList = PLAYLIST_LISTS.find((name) => name === list);
  if (playlistList !== undefined) return <PlaylistHealthList list={playlistList} />;
  const found = LISTS.find((name) => name === list);
  return found === undefined ? null : <LibraryHealthList list={found} />;
}
