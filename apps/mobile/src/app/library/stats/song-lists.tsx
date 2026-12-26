import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import { View } from "react-native";

import { grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { StagedSections } from "@/components/StagedSections";
import { Text } from "@/components/Text";
import { useScreenContent } from "@/lib/screenTiming";
import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { StatsSongRows } from "@/stats/StatsSongRows";
import { useStatsSongs } from "@/stats/statsSongsRead";

/** A short list's height, so the first frame fills the screen: a title and two rows. */
const LIST_ESTIMATE = grid.row * 3;

/** Stats › Songs: the songs skipped, heard out, repeated, dropped and kept over 12 months. */
export default function StatsSongListsScreen() {
  const { strings } = useLocalisation();
  const lists = useStatsSongs();
  useScreenContent(lists !== undefined);
  const bottomInset = useChromeInset();
  const { scrollRef } = useListScroll(0);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={strings.statsSongs.title} />
      <HeldAnimatedScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      >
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
      </HeldAnimatedScrollView>
    </View>
  );
}
