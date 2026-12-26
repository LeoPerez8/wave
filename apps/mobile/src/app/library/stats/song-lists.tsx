import IconChartBar from "@tabler/icons-react-native/IconChartBar";

import { grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { EmptyState } from "@/components/EmptyState";
import { StagedSections } from "@/components/StagedSections";
import { Text } from "@/components/Text";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { StatsPage } from "@/stats/StatsPage";
import { StatsSongRows } from "@/stats/StatsSongRows";
import { useStatsSongs } from "@/stats/statsSongsRead";

/** A short list's height, so the first frame fills the screen: a title and two rows. */
const LIST_ESTIMATE = grid.row * 3;

/** Stats › Songs: the songs skipped, heard out, repeated, dropped and kept over 12 months. */
export default function StatsSongListsScreen() {
  const { strings } = useLocalisation();
  const lists = useStatsSongs();
  useScreenContent(lists !== undefined);
  return (
    <StatsPage title={strings.statsSongs.title}>
      <Text variant="footnote" tone="secondary">
        {strings.stats.periods.year.label}
      </Text>
      {lists !== undefined && lists.length === 0 && (
        <EmptyState
          icon={IconChartBar}
          title={strings.statsSongs.noneTitle}
          message={strings.statsSongs.noneMessage}
        />
      )}
      <StagedSections name="StatsSongLists" estimate={LIST_ESTIMATE}>
        {lists?.map((list) => (
          <TitledSection key={list.kind} title={strings.statsSongs.lists[list.kind]}>
            <StatsSongRows {...list} />
          </TitledSection>
        ))}
      </StagedSections>
    </StatsPage>
  );
}
