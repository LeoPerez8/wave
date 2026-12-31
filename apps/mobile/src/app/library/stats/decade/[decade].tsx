import { statsDecadeRoute, type QueueContext } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useMemo } from "react";

import { useLocalisation } from "@/localisation/localisation";
import { usePageFlight } from "@/motion/pageFlight";
import { decadeDigits, DecadeRowsStart } from "@/stats/decadeFlight";
import { StatsSongListScreen } from "@/stats/StatsSongListScreen";
import { NothingPlayed } from "@/stats/StatsViews";
import { useStatsDecade } from "@/stats/taste";
import { usePageArrival } from "@/stats/usePageArrival";

/** Stats › Taste and Library › a decade: the songs that came out in it, as Stats ranks songs. */
export default function StatsDecadeScreen() {
  const { statsTaste } = useLocalisation().strings;
  const params = useLocalSearchParams<{ decade: string; songs?: string }>();
  const decade = statsDecadeRoute(params.decade);
  const flight = usePageFlight();
  const songs = usePageArrival(flight, useStatsDecade(decade));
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
      flight={flight}
      titleCarried={decade === undefined ? undefined : decadeDigits(decade)}
      rowsStart={
        flight !== "" && (
          <DecadeRowsStart
            flight={flight}
            songs={Number(params.songs ?? 0)}
            waiting={songs === undefined}
          />
        )
      }
      empty={<NothingPlayed period="all" />}
    />
  );
}
