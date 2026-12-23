import {
  entryDivider,
  historyMonthOf,
  historyMonthTitle,
  ICON,
  type OverlayRect,
} from "@wave/core";
import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import type { ListeningHistoryMonth } from "@wave/client/db/listeningHistory";
import { memo, useRef, type ComponentRef } from "react";
import { View } from "react-native";

import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { measureRectNow } from "@/motion/measureRect";
import { showError } from "@/overlay/alert";
import { CardEntries } from "@/overlay/CardEntries";
import { useOverlayFlow } from "@/overlay/flow";
import { followUp, openOverlay } from "@/overlay/overlay";
import { useThemeColor } from "@/theme/useThemeColor";

import { LibraryStore } from "./LibraryStore";
import { appRuntime } from "./runtime";

/** The chevron after a day's title: as tall as its line, so the rows stay put as it comes and goes. */
const CHEVRON = { size: 16, stroke: ICON.caption.stroke } as const;

/** The card's months, the one [shown] checked. */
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

/**
 * Opens the card of months with plays next to the day at [anchor], the month of the play at [time]
 * checked. They are read here, on the press. The month chosen hands its latest play to [goTo].
 */
export const openHistoryMonths = (
  time: number,
  goTo: (playId: number) => void,
  anchor: OverlayRect | undefined,
): void => {
  void followUp(async () => {
    const { strings } = currentLocalisation();
    try {
      const months = await appRuntime.runPromise(
        LibraryStore.use((store) => store.listeningHistoryMonths),
      );
      if (months.length === 0) return;
      openOverlay({
        label: strings.listeningHistory.goTo,
        anchor,
        render: (close) => (
          <Months
            months={months}
            shown={historyMonthOf(time).start}
            choose={({ latestPlayId }) => {
              close();
              goTo(latestPlayId);
            }}
          />
        ),
      });
    } catch (error) {
      void showError(strings.listeningHistory.failed, error);
    }
  });
};

/**
 * A day's heading in Listening History, 8dp over its plays and 40dp under the day before ([first]:
 * 24dp under the Find field). A tap opens the months to go to (#2665). It is a heading to a screen
 * reader too, so days can be moved between: Android gives a pressable header both, in one stop,
 * and its label says what the tap does. While plays are being checked it is a plain heading, as a
 * result's Go to this moment leaves its row then: going to a month would leave the selection behind.
 */
export const HistoryDayHead = memo(function HistoryDayHead({
  title,
  time,
  first,
  selecting,
  goTo,
}: {
  title: string;
  /** When one of the day's plays started. */
  time: number;
  first: boolean;
  selecting: boolean;
  goTo: (playId: number) => void;
}) {
  const { strings } = useLocalisation();
  const secondary = useThemeColor("secondary");
  // The card sits under the title, which stays veiled: the press around it is mostly empty room.
  const line = useRef<ComponentRef<typeof View>>(null);
  // The press takes in 24dp of the room over the title, so it is 48dp tall.
  const room = {
    marginTop: first ? 0 : CELL * 2,
    paddingTop: CELL * 3,
    paddingBottom: CELL,
  };
  if (selecting)
    return (
      <View style={room}>
        <CatalogLine header>{title}</CatalogLine>
      </View>
    );
  return (
    <Press
      accessibilityRole="header"
      accessibilityLabel={strings.listeningHistory.goToMonth(title)}
      haptic="selection"
      opensMenu
      menuHighlight={false}
      onPress={() => openHistoryMonths(time, goTo, measureRectNow(line.current))}
      className="self-start"
      style={room}
    >
      <View
        ref={line}
        collapsable={false}
        className="flex-row items-center"
        style={{ gap: CELL / 2 }}
      >
        <CatalogLine>{title}</CatalogLine>
        <IconChevronDown size={CHEVRON.size} color={secondary} strokeWidth={CHEVRON.stroke} />
      </View>
    </Press>
  );
});
