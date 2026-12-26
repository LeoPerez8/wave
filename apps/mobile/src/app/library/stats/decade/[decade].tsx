import { statsDecadeRoute, type QueueContext } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useMemo } from "react";

import { useLocalisation } from "@/localisation/localisation";
import { StatsSongListScreen } from "@/stats/StatsSongListScreen";
import { NothingPlayed } from "@/stats/StatsViews";
import { useStatsDecade } from "@/stats/taste";

/** Stats › Taste and Library › a decade: the songs that came out in it, as Stats ranks songs. */
export default function StatsDecadeScreen() {
  const { statsTaste } = useLocalisation().strings;
  const decade = statsDecadeRoute(useLocalSearchParams<{ decade: string }>().decade);
  const songs = useStatsDecade(decade);
  const context = useMemo(
    (): QueueContext => ({ kind: "stats", id: `decade-${decade}` }),
    [decade],
  );
  return (
    <StatsSongListScreen
      title={decade === undefined ? statsTaste.decades : statsTaste.decade(decade)}
      songs={songs}
      context={context}
      numbered
      empty={<NothingPlayed period="all" />}
    />
  );
}
