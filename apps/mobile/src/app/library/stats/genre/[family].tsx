import { statsGenreRoute } from "@wave/core";
import { useLocalSearchParams } from "expo-router";

import { StatsGenreScreen } from "@/stats/StatsGenreScreen";

/** Stats › a genre: what a tap on a bar of the podium opens, over the same period. */
export default function StatsGenreRoute() {
  const params = useLocalSearchParams<{ family: string; period: string }>();
  return <StatsGenreScreen route={statsGenreRoute(params.family, params.period)} />;
}
