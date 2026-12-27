import { entryDivider, historyMonthOf, historyMonthTitle, type OverlayRect } from "@wave/core";
import type { ListeningHistoryMonth } from "@wave/client/db/listeningHistory";
import { memo } from "react";
import { View } from "react-native";

import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { showError } from "@/overlay/alert";
import { CardEntries } from "@/overlay/CardEntries";
import { useOverlayFlow } from "@/overlay/flow";
import { followUp, openOverlay } from "@/overlay/overlay";
import { LibraryStore } from "./LibraryStore";
import { appRuntime } from "./runtime";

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

/** Existing canvas entry point for the month card; the screen now uses its visible month arrows. */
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

/** A day group in Listening History; its month is named once by the visible selector. */
export const HistoryDayHead = memo(function HistoryDayHead({
  title,
  first,
}: {
  title: string;
  first: boolean;
}) {
  return (
    <View style={{ marginTop: first ? 0 : CELL * 2, paddingTop: CELL * 3, paddingBottom: CELL }}>
      <CatalogLine header>{title}</CatalogLine>
    </View>
  );
});
