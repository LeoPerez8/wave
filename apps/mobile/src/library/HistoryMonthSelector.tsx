import { ICON, RADIUS, historyMonthTitle } from "@wave/core";
import type { ListeningHistoryMonth } from "@wave/client/db/listeningHistory";
import IconChevronLeft from "@tabler/icons-react-native/IconChevronLeft";
import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import { useRef, type ComponentRef } from "react";
import { View } from "react-native";

import { Text } from "@/components/Text";
import { IconButton } from "@/components/IconButton";
import { endFlight } from "@/motion/flight";
import { usePageFlight } from "@/motion/pageFlight";
import { Press } from "@/motion/Press";
import { measureRectNow } from "@/motion/measureRect";
import { useLocalisation } from "@/localisation/localisation";
import { openHistoryMonths } from "./HistoryDayHead";
import { openHistoryMonthAt } from "./routes";
import { CELL, grid } from "@/catalog/grid";
import { MotionSlot } from "@/motion/MotionSlot";

/** Visible month controls for Listening History, including its all-month picker. */
export function HistoryMonthSelector({
  months,
  shown,
}: {
  months: readonly ListeningHistoryMonth[];
  shown: number;
}) {
  const titleRef = useRef<ComponentRef<typeof View>>(null);
  const { language, strings } = useLocalisation();
  const flight = usePageFlight();
  const goTo = (month: ListeningHistoryMonth) => {
    // Another month is another screen: the day this one opened from isn't what Back returns to.
    endFlight(flight);
    openHistoryMonthAt(month);
  };
  const index = Math.max(
    0,
    months.findIndex((month) => month.start === shown),
  );
  const month = months[index];
  if (month === undefined) return null;
  const title = historyMonthTitle(month.start, language);
  return (
    <View
      className="flex-row items-center justify-between bg-fill"
      style={{
        borderRadius: RADIUS.choice,
        marginHorizontal: grid.margin,
        marginVertical: CELL,
        paddingHorizontal: CELL,
      }}
    >
      <IconButton
        icon={IconChevronLeft}
        size={ICON.button.size * 2}
        label={strings.listeningHistory.previousMonth}
        disabled={index >= months.length - 1}
        onPress={() => {
          const previous = months[index + 1];
          if (previous) goTo(previous);
        }}
      />
      <View ref={titleRef} className="flex-1">
        <Press
          accessibilityRole="button"
          accessibilityLabel={title}
          className="min-h-12 items-center justify-center"
          onPress={() =>
            openHistoryMonths(months, month.start, goTo, measureRectNow(titleRef.current))
          }
        >
          <MotionSlot swapKey={month.start}>
            <Text variant="title3" accessibilityRole="header" className="text-center">
              {title}
            </Text>
          </MotionSlot>
        </Press>
      </View>
      <IconButton
        icon={IconChevronRight}
        size={ICON.button.size * 2}
        label={strings.listeningHistory.nextMonth}
        disabled={index === 0}
        onPress={() => {
          const next = months[index - 1];
          if (next) goTo(next);
        }}
      />
    </View>
  );
}
