import { drawnTextScale, homeListeningWeek, tabNameScale, textEm } from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import { useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";
import { CELL, grid } from "@/catalog/grid";
import { useReducedMotion } from "@/motion/motionDuration";
import { MotionSwap } from "@/motion/MotionSwap";
import { visibleCellTransition } from "@/motion/visibleCellTransition";
import { TitledSection } from "@/catalog/TitledSection";
import { Text } from "@/components/Text";
import { CAPTION_SIZE, heldText } from "@/components/textVariants";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { useStatsListening } from "@/stats/hooks";
import { HomeSectionSpace } from "./HomeSectionSpace";
import { useSnapshotted } from "./homeSnapshot";
import { statsTitleAction } from "./statsTitleAction";

export function HomeStats() {
  const { strings, language } = useLocalisation();
  const reduced = useReducedMotion();
  const input = useSnapshotted("stats", useStatsListening("week"));
  const { width } = useWindowDimensions();
  const grown = drawnTextScale(useDrawnTextSizes(), CAPTION_SIZE);
  if (input === undefined) return <HomeSectionSpace id="stats" />;
  const week = homeListeningWeek(input, language);
  // The days' names stay on one line, so the bars stand on one: the chart goes under the total when
  // they don't fit beside it, and they give up what they grew where even that is too narrow.
  const page = width - 2 * grid.margin;
  const names = week.days.map(({ label }) => label ?? "");
  const scale = tabNameScale(names, { room: page / names.length, fontScale: grown });
  const held = heldText("caption", scale, grown);
  const day = Math.max(...names.map(textEm)) * CAPTION_SIZE * scale;
  return (
    <TitledSection title={strings.home.sections.stats} open={statsTitleAction(strings, "week")}>
      <View
        className="flex-row flex-wrap items-center justify-between"
        style={{ columnGap: CELL, rowGap: CELL * 2 }}
      >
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
          style={{ flexGrow: 1, minWidth: Math.min(page, day * names.length) }}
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
              <Text variant="caption" weight={500} tone="secondary" numberOfLines={1} {...held}>
                {day.label}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </TitledSection>
  );
}
