import { useLocalSearchParams } from "expo-router";
import { HEALTH_PROBLEMS } from "@wave/core";

import { LibraryHealthList } from "@/settings/LibraryHealthList";

const LISTS = [...HEALTH_PROBLEMS.filter((problem) => problem !== "duplicates"), "left"] as const;

/** Library Health › a problem's list (No Cover, No Genre, No Lyrics, No Year…) or Left as Is. */
export default function LibraryHealthListScreen() {
  const { list } = useLocalSearchParams<{ list: string }>();
  const found = LISTS.find((name) => name === list);
  return found === undefined ? null : <LibraryHealthList list={found} />;
}
