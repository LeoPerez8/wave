import { statsDecadeRoute } from "@wave/core";
import { useLocalSearchParams } from "expo-router";

import { StatsDecadeScreen } from "@/stats/StatsDecadeScreen";

/** Stats › Taste and Library › a decade: what a tap on its bar opens, over all time. */
export default function StatsDecadeRoute() {
  const { decade } = useLocalSearchParams<{ decade: string }>();
  return <StatsDecadeScreen decade={statsDecadeRoute(decade)} />;
}
