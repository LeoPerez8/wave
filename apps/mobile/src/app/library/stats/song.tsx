import { useLocalSearchParams } from "expo-router";

import { readStatsOfSong } from "@/library/routes";
import { SongStatsPage } from "@/stats/SongStatsPage";

/** The stats of the song its Song Details card named (`openSongStats`). */
export default function SongStatsScreen() {
  const { song } = useLocalSearchParams<{ song: string }>();
  return <SongStatsPage song={readStatsOfSong(song)} />;
}
