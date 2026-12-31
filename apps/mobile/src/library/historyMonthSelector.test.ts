import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { ListeningHistoryMonth } from "@wave/client/db/listeningHistory";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const phone = {
  picked: [] as number[],
  opened: [] as { months: readonly ListeningHistoryMonth[]; shown: number }[],
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(globalThis, { historyMonthSelectorTest: phone });

const url = import.meta.resolve("./HistoryMonthSelector.tsx");
const [{ HistoryMonthSelector }] = await loadWithStubs<
  [typeof import("./HistoryMonthSelector.tsx")]
>(
  [url],
  stubImports([url], /^(react$|@wave\/)/, {
    "react-native": { View: '"view"' },
    "@/components/Text": { Text: '"text"' },
    "@/components/IconButton": { IconButton: '"icon-button"' },
    "@/motion/Press": { Press: '"press"' },
    "@/motion/flight": { endFlight: "() => {}" },
    "@/motion/pageFlight": { usePageFlight: '() => ""' },
    "@/motion/MotionSlot": {
      MotionSlot: '"motion-slot"',
    },
    "@/catalog/grid": { CELL: "8", grid: "{ margin: 24 }" },
    "@/localisation/localisation": {
      useLocalisation:
        '() => ({ language: "en", strings: { listeningHistory: { previousMonth: "Previous month", nextMonth: "Next month" } } })',
    },
    "./HistoryDayHead": {
      openHistoryMonths:
        "(months, shown) => globalThis.historyMonthSelectorTest.opened.push({ months, shown })",
    },
    "./routes": {
      openHistoryMonthAt:
        "({ latestPlayId }) => globalThis.historyMonthSelectorTest.picked.push(latestPlayId)",
    },
  }),
);

const month = (year: number, at: number, latestPlayId: number): ListeningHistoryMonth => ({
  start: new Date(year, at - 1, 1).getTime(),
  latestPlayId,
});

const months = [month(2026, 12, 90), month(2026, 10, 40), month(2025, 12, 7)];
const draw = async (shown = new Date(2026, 9, 1).getTime()): Promise<ReactTestRenderer> => {
  let screen!: ReactTestRenderer;
  await act(() => {
    screen = create(
      createElement(HistoryMonthSelector, {
        months,
        shown,
      }),
    );
  });
  return screen;
};

test("changing months crossfades the title in the same selector slot", async () => {
  const screen = await draw();
  const slot = screen.root.findByType("motion-slot" as never);
  assert.equal(slot.props.swapKey, months[1]?.start);
  await act(() =>
    screen.update(
      createElement(HistoryMonthSelector, {
        months,
        shown: months[0]!.start,
      }),
    ),
  );
  assert.equal(screen.root.findByType("motion-slot" as never).props.swapKey, months[0]?.start);
});

test("the month title opens the month picker at the visible month", async () => {
  phone.opened = [];
  const screen = await draw();
  const title = screen.root.findByType("press" as never);
  assert.equal(title.props.accessibilityRole, "button");
  await act(() => title.props.onPress());
  assert.deepEqual(phone.opened, [{ months, shown: new Date(2026, 9, 1).getTime() }]);
});

test("visible arrows continue to open the adjacent month at its latest play", async () => {
  phone.picked = [];
  const screen = await draw();
  const arrows = screen.root.findAllByType("icon-button" as never);
  await act(() => arrows[0]!.props.onPress());
  await act(() => arrows[1]!.props.onPress());
  assert.deepEqual(phone.picked, [7, 90]);
});
