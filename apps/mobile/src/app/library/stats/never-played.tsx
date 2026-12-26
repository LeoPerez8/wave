import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import type { QueueContext } from "@wave/core";

import { EmptyState } from "@/components/EmptyState";
import { useLocalisation } from "@/localisation/localisation";
import { StatsSongListScreen } from "@/stats/StatsSongListScreen";
import { useNeverPlayed } from "@/stats/taste";

const CONTEXT: QueueContext = { kind: "stats", id: "never-played" };

/** Stats › Taste and Library › Never played: the Library's songs never heard, by title. */
export default function StatsNeverPlayedScreen() {
  const { strings } = useLocalisation();
  const songs = useNeverPlayed();
  return (
    <StatsSongListScreen
      title={strings.statsTaste.neverPlayed}
      songs={songs}
      context={CONTEXT}
      numbered={false}
      empty={
        <EmptyState
          icon={IconChartBar}
          title={strings.statsTaste.neverPlayed}
          message={strings.madeForYou.empty.neverPlayed}
        />
      }
    />
  );
}
