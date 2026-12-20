import { useLocalSearchParams } from "expo-router";
import { HEALTH_PROBLEMS } from "@wave/core";

import { LibraryHealthList } from "@/settings/LibraryHealthList";
import { PLAYLIST_LISTS, PlaylistHealthList } from "@/settings/PlaylistHealthList";

const LISTS = [...HEALTH_PROBLEMS.filter((problem) => problem !== "duplicates"), "left"] as const;

/**
 * Library Health › a problem's list (No Cover, No Genre, No Lyrics, No Year…), Left as Is, a
 * Playlists row's list (Not Found, Unavailable, Repeated, Only Play Online), or Swapped for You.
 */
export default function LibraryHealthListScreen() {
  const { list } = useLocalSearchParams<{ list: string }>();
  const playlists = PLAYLIST_LISTS.find((name) => name === list);
  if (playlists !== undefined) return <PlaylistHealthList list={playlists} />;
  const found = LISTS.find((name) => name === list);
  return found === undefined ? null : <LibraryHealthList list={found} />;
}
