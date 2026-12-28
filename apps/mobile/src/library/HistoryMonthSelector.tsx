import { ICON, historyMonthTitle } from "@wave/core";
import type { ListeningHistoryMonth } from "@wave/client/db/listeningHistory";
import IconChevronLeft from "@tabler/icons-react-native/IconChevronLeft";
import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import { useRef, type ComponentRef } from "react";
import { View } from "react-native";

import { Text } from "@/components/Text";
import { IconButton } from "@/components/IconButton";
import { Press } from "@/motion/Press";
import { measureRectNow } from "@/motion/measureRect";
import { useLocalisation } from "@/localisation/localisation";
import { openHistoryMonths } from "./HistoryDayHead";
import { openHistoryMonthAt } from "./routes";
import { CELL } from "@/catalog/grid";

/** Visible month controls for Listening History, including its all-month picker. */
export function HistoryMonthSelector({
  months,
  shown,
  onOpenMonthPicker,
}: {
  months: readonly ListeningHistoryMonth[];
  shown: number;
  onOpenMonthPicker?: (time: number) => void;
}) {
  const titleRef = useRef<ComponentRef<typeof View>>(null);
  const { language, strings } = useLocalisation();
  const openMonthPicker =
    onOpenMonthPicker ??
    ((time: number) =>
      openHistoryMonths(time, openHistoryMonthAt, measureRectNow(titleRef.current)));
  const index = Math.max(
    0,
    months.findIndex((month) => month.start === shown),
  );
  const month = months[index];
  if (month === undefined) return null;
  const title = historyMonthTitle(month.start, language);
  return (
    <View className="flex-row items-center justify-between" style={{ paddingVertical: CELL }}>
      <IconButton
        icon={IconChevronLeft}
        size={ICON.button.size * 2}
        label={strings.listeningHistory.previousMonth}
        disabled={index >= months.length - 1}
        onPress={() => {
          const previous = months[index + 1];
          if (previous) openHistoryMonthAt(previous.latestPlayId);
        }}
      />
      <View ref={titleRef} className="min-h-12 flex-1">
        <Press
          accessibilityRole="button"
          accessibilityLabel={title}
          className="h-full items-center justify-center"
          onPress={() => openMonthPicker(month.start)}
        >
          <Text variant="title3" accessibilityRole="header">
            {title}
          </Text>
        </Press>
      </View>
      <IconButton
        icon={IconChevronRight}
        size={ICON.button.size * 2}
        label={strings.listeningHistory.nextMonth}
        disabled={index === 0}
        onPress={() => {
          const next = months[index - 1];
          if (next) openHistoryMonthAt(next.latestPlayId);
        }}
      />
    </View>
  );
}
