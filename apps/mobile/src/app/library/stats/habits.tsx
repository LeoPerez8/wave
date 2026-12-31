import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import { habitStreakFacts } from "@wave/core";

import { TitledSection } from "@/catalog/TitledSection";
import { EmptyState } from "@/components/EmptyState";
import { StagedSections } from "@/components/StagedSections";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";
import { DaysCalendar, HoursMap } from "@/stats/HabitCharts";
import { HabitParts, HabitRecordRows } from "@/stats/HabitFacts";
import { StatFacts } from "@/stats/StatFacts";
import { useStatsHabits } from "@/stats/statsHabitsRead";
import { StatsPage } from "@/stats/StatsPage";

/** A short section's height with its title, so the first frame fills the screen. */
const SECTION_ESTIMATE = 120;

/** Stats › Habits: when the listener listens, over this calendar year, its map over 12 months. */
export default function StatsHabitsScreen() {
  const { language, strings } = useLocalisation();
  const habits = useStatsHabits();
  const text = strings.statsHabits;
  return (
    <StatsPage title={text.title} ready={habits !== undefined}>
      <Text variant="footnote" tone="secondary">
        {habits?.year ?? " "}
      </Text>
      <MotionSlot
        swapKey={habits === undefined ? "loading" : "ready"}
        ownHeight={habits !== undefined}
      >
        {habits?.days.length === 0 && habits.streaks === null && habits.hours === null && (
          <EmptyState icon={IconChartBar} title={text.noneTitle} message={text.noneMessage} />
        )}
        {habits !== undefined && (
          <StagedSections name="StatsHabits" estimate={SECTION_ESTIMATE}>
            {habits.hours !== null && (
              <TitledSection title={text.hours} note={strings.stats.periods.year.label}>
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
      </MotionSlot>
    </StatsPage>
  );
}
