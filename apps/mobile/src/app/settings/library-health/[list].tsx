import { useLocalSearchParams } from "expo-router";
import { HEALTH_PROBLEMS } from "@wave/core";

import { LibraryHealthList } from "@/settings/LibraryHealthList";
import { LibraryHealthVideos } from "@/settings/LibraryHealthVideos";
import { PlaylistHealthList } from "@/settings/PlaylistHealthList";

const LISTS = [
  ...HEALTH_PROBLEMS.filter((problem) => problem !== "duplicates" && problem !== "videos"),
  "left",
] as const;

/**
 * Library Health › a problem's list (No Cover, No Genre, No Lyrics, No Year…), Music Videos,
 * Left as Is, or Swapped for You.
 */
export default function LibraryHealthListScreen() {
  const { list } = useLocalSearchParams<{ list: string }>();
  if (list === "swapped") return <PlaylistHealthList list="swapped" />;
  if (list === "videos") return <LibraryHealthVideos />;
  const found = LISTS.find((name) => name === list);
  return found === undefined ? null : <LibraryHealthList list={found} />;
}
