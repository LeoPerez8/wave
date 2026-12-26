import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import { habitStreakFacts } from "@wave/core";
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
import { DaysCalendar, HoursMap } from "@/stats/HabitCharts";
import { HabitParts, HabitRecordRows } from "@/stats/HabitFacts";
import { StatFacts } from "@/stats/StatFacts";
import { useStatsHabits } from "@/stats/statsHabitsRead";

/** A short section's height with its title, so the first frame fills the screen. */
const SECTION_ESTIMATE = 120;

/** Stats › Habits: when the listener listens, over this calendar year. */
export default function StatsHabitsScreen() {
  const { language, strings } = useLocalisation();
  const habits = useStatsHabits();
  useScreenContent(habits !== undefined);
  const bottomInset = useChromeInset();
  const { scrollRef } = useListScroll(0);
  const text = strings.statsHabits;
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={text.title} />
      <HeldAnimatedScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      >
        <Text variant="footnote" tone="secondary">
          {habits?.year ?? " "}
        </Text>
        {habits?.days.length === 0 && habits.streaks === null && (
          <EmptyState icon={IconChartBar} title={text.noneTitle} message={text.noneMessage} />
        )}
        {habits !== undefined && (
          <StagedSections name="StatsHabits" estimate={SECTION_ESTIMATE}>
            {habits.hours !== null && (
              <TitledSection title={text.hours}>
                <HoursMap hours={habits.hours} />
              </TitledSection>
            )}
            {habits.days.length > 0 && (
              <TitledSection title={text.days}>
                <DaysCalendar habits={habits} />
              </TitledSection>
            )}
            {habits.streaks !== null && (
              <TitledSection title={text.streak}>
                <StatFacts facts={habitStreakFacts(habits.streaks, language)} />
              </TitledSection>
            )}
            {habits.records !== null && (
              <TitledSection title={text.records}>
                <HabitRecordRows records={habits.records} />
              </TitledSection>
            )}
            {habits.parts.length > 0 && (
              <TitledSection title={text.partsOfDay}>
                <HabitParts parts={habits.parts} />
              </TitledSection>
            )}
          </StagedSections>
        )}
      </HeldAnimatedScrollView>
    </View>
  );
}
