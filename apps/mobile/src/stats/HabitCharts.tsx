import {
  chartShade,
  habitDaysView,
  habitHoursView,
  type HabitCell,
  type HabitHours,
  type StatsHabits,
} from "@wave/core";
import { useMemo, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { openHistoryAt } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";

import { MotionSwap } from "@/motion/MotionSwap";
import { useThemeColor } from "@/theme/useThemeColor";

import { CellGrid } from "./CellGrid";
import { startDayFlight } from "./dayFlight";
import { HOLD_MS, HourSlide } from "./HourSlide";
import { HourCard, type OpenedHour } from "./HourCard";

/** The weekdays' names beside the map, at font scale 1, and a square's height there. */
const WEEKDAYS = 34;
const HOUR_CELL = 20;
const GAP = 2;
/** Squares this small are barely rounded. */
const HOUR_RADIUS = 3;
const DAY_RADIUS = 2;
/** A caption's and a footnote's line at font scale 1. */
const CAPTION_LINE = 16;
const FOOTNOTE_LINE = 18;

/** Labels over a grid, each at the start or in the middle of its share of the width. */
function GridAxis({ labels, centred = false }: { labels: readonly string[]; centred?: boolean }) {
  return (
    <View className="flex-row" importantForAccessibility="no-hide-descendants">
      {labels.map((label) => (
        <Text
          key={label}
          variant="caption"
          tone="secondary"
          className={centred ? "flex-1 text-center" : "flex-1"}
        >
          {label}
        </Text>
      ))}
    </View>
  );
}

const everyHour = () => true;

/**
 * Weekday by hour: the listener's hour over it, and under it what the square tapped says and the
 * card of its songs. A tap on the same square takes them away.
 */
export function HoursMap({ hours }: { hours: readonly HabitHours[] }) {
  const { language } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const view = useMemo(() => habitHoursView(hours, language), [hours, language]);
  const [accent, background] = useThemeColor(["accent", "background"]);
  const [tapped, setTapped] = useState<number | null>(null);
  const [opened, setOpened] = useState<OpenedHour | null>(null);
  const names = WEEKDAYS * fontScale;
  const cellHeight = Math.max(HOUR_CELL, CAPTION_LINE * fontScale);
  return (
    <View style={{ gap: CELL * 1.5 }}>
      <Text variant="body">{view.line}</Text>
      <View style={{ gap: GAP }}>
        <View style={{ paddingLeft: names + GAP }}>
          <GridAxis labels={view.axis} />
        </View>
        <View className="flex-row" style={{ gap: GAP }}>
          <View importantForAccessibility="no-hide-descendants" style={{ width: names, gap: GAP }}>
            {view.weekdays.map((day) => (
              <View key={day} className="justify-center" style={{ height: cellHeight }}>
                <Text variant="caption" tone="secondary" numberOfLines={1}>
                  {day}
                </Text>
              </View>
            ))}
          </View>
          <View className="flex-1">
            <HourSlide cells={view.cells} radius={HOUR_RADIUS}>
              <CellGrid
                cells={view.cells}
                opens={everyHour}
                summary={view.summary}
                cellHeight={cellHeight}
                radius={HOUR_RADIUS}
                selected={tapped}
                start={view.best}
                tapWithin={HOLD_MS}
                onPress={(cell, place) => {
                  const songs = hours[cell]!.songs;
                  const again = cell === tapped;
                  const colour = chartShade(accent, background, view.cells[cell]!.shade);
                  setTapped(again ? null : cell);
                  setOpened(again || songs === 0 ? null : { cell, songs, colour, place });
                }}
              />
            </HourSlide>
          </View>
        </View>
        {/* Its two lines are there before the tap, so what follows doesn't move. */}
        <View style={{ minHeight: 2 * FOOTNOTE_LINE * fontScale, marginTop: CELL }}>
          <MotionSwap swapKey={tapped === null ? undefined : String(tapped)} wraps>
            {tapped !== null && (
              <Text variant="footnote" tone="secondary" accessibilityLiveRegion="polite">
                {view.cells[tapped]?.said}
              </Text>
            )}
          </MotionSwap>
        </View>
        <HourCard hour={opened} />
      </View>
    </View>
  );
}

const heardThen = ({ playId }: HabitCell) => playId != null;

/** The year so far, half a year to a grid: a day with music opens Listening History on it. */
export function DaysCalendar({ habits }: { habits: Pick<StatsHabits, "year" | "days"> }) {
  const [accent, background] = useThemeColor(["accent", "background"]);
  const { language } = useLocalisation();
  const halves = useMemo(() => habitDaysView(habits, language), [habits, language]);
  return (
    <View style={{ gap: CELL }}>
      {halves.map(({ cells, axis, summary }) => (
        <View key={axis[0]} style={{ gap: CELL / 2 }}>
          <GridAxis labels={axis} centred />
          <CellGrid
            cells={cells}
            opens={heardThen}
            summary={summary}
            radius={DAY_RADIUS}
            start={cells.findLastIndex((cell) => cell !== null && heardThen(cell))}
            onPress={(index, place) => {
              const cell = cells[index];
              if (cell?.playId == null) return;
              startDayFlight(cell.playId, place, chartShade(accent, background, cell.shade));
              openHistoryAt(cell.playId);
            }}
          />
        </View>
      ))}
    </View>
  );
}
