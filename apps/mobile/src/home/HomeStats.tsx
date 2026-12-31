import { homeListeningWeek } from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import { View } from "react-native";
import Animated from "react-native-reanimated";
import { CELL } from "@/catalog/grid";
import { useReducedMotion } from "@/motion/motionDuration";
import { MotionSwap } from "@/motion/MotionSwap";
import { visibleCellTransition } from "@/motion/visibleCellTransition";
import { TitledSection } from "@/catalog/TitledSection";
import { Text } from "@/components/Text";
import { useStatsListening } from "@/stats/hooks";
import { HomeSectionSpace } from "./HomeSectionSpace";
import { useSnapshotted } from "./homeSnapshot";
import { statsTitleAction } from "./statsTitleAction";

export function HomeStats() {
  const { strings, language } = useLocalisation();
  const reduced = useReducedMotion();
  const input = useSnapshotted("stats", useStatsListening("week"));
  if (input === undefined) return <HomeSectionSpace id="stats" />;
  const week = homeListeningWeek(input, language);
  return (
    <TitledSection title={strings.home.sections.stats} open={statsTitleAction(strings, "week")}>
      <View className="flex-row flex-wrap items-center justify-between" style={{ gap: CELL * 2 }}>
        <View
          accessible
          accessibilityLabel={[
            strings.stats.facts.timeListened,
            strings.stats.periods.week.label,
            week.spoken,
          ].join(", ")}
        >
          <MotionSwap swapKey={week.time}>
            <Text variant="title2" weight={500} tabular>
              {week.time}
            </Text>
          </MotionSwap>
          <Text variant="footnote" tone="secondary">
            {strings.stats.periods.week.label}
          </Text>
        </View>
        <View
          className="flex-row items-end"
          style={{ gap: CELL / 2, flexGrow: 1, minWidth: CELL * 19 }}
        >
          {week.days.map((day) => (
            <View
              key={day.start}
              accessible
              accessibilityLabel={day.spoken}
              className="flex-1 items-center"
              style={{ gap: CELL / 2 }}
            >
              <Animated.View
                layout={reduced ? undefined : visibleCellTransition}
                className={day.ratio === 0 ? "bg-fill" : "bg-accent"}
                style={{
                  width: CELL * 1.5,
                  height: Math.max(2, day.ratio * CELL * 5),
                  borderRadius: CELL / 2,
                }}
              />
              <Text variant="footnote" tone="secondary">
                {day.label}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </TitledSection>
  );
}
