import { entryDivider, historyMonthTitle, RADIUS, type OverlayRect } from "@wave/core";
import type { ListeningHistoryMonth } from "@wave/client/db/listeningHistory";
import { memo } from "react";
import { View } from "react-native";

import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { MotionHighlight } from "@/motion/MotionHighlight";
import { CardEntries } from "@/overlay/CardEntries";
import { useOverlayFlow } from "@/overlay/flow";
import { openOverlay } from "@/overlay/overlay";

function Months({
  months,
  shown,
  choose,
}: {
  months: readonly ListeningHistoryMonth[];
  shown: number;
  choose: (month: ListeningHistoryMonth) => void;
}) {
  const flow = useOverlayFlow();
  const { language, strings } = useLocalisation();
  return (
    <>
      <CatalogLine header className="mb-2 shrink-0">
        {strings.listeningHistory.goTo}
      </CatalogLine>
      <CardEntries>
        {months.map((month, index) => (
          <CardChoiceRow
            key={month.start}
            label={historyMonthTitle(month.start, language)}
            selected={month.start === shown}
            divider={entryDivider(index, months.length, flow)}
            onPress={() => choose(month)}
          />
        ))}
      </CardEntries>
    </>
  );
}

/** The same index and selected month as the arrows that flank the title. */
export const openHistoryMonths = (
  months: readonly ListeningHistoryMonth[],
  shown: number,
  goTo: (month: ListeningHistoryMonth) => void,
  anchor: OverlayRect | undefined,
): void => {
  if (months.length === 0) return;
  openOverlay({
    label: currentLocalisation().strings.listeningHistory.goTo,
    anchor,
    render: (close) => (
      <Months
        months={months}
        shown={shown}
        choose={(month) => {
          close();
          goTo(month);
        }}
      />
    ),
  });
};

/** A day group in Listening History; its month is named once by the visible selector. */
export const HistoryDayHead = memo(function HistoryDayHead({
  title,
  first,
  lit,
}: {
  title: string;
  first: boolean;
  /** Lights the date once as this changes: the day a calendar's square opened. */
  lit?: string | undefined;
}) {
  return (
    <View style={{ marginTop: first ? 0 : CELL * 2, paddingTop: CELL * 3, paddingBottom: CELL }}>
      <View>
        <MotionHighlight run={lit} owner={title} radius={RADIUS.badge} />
        <CatalogLine header>{title}</CatalogLine>
      </View>
    </View>
  );
});
