/** A day's heading in Listening History and the card of months it opens (#2665). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { catalogueOf } from "@wave/core";
import type { ListeningHistoryMonth } from "@wave/client/db/listeningHistory";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

interface Card {
  readonly label: string;
  readonly anchor: unknown;
  readonly render: (close: () => void) => ReactElement;
}
const phone = {
  strings: catalogueOf("en"),
  reads: 0,
  months: [] as readonly ListeningHistoryMonth[],
  cards: [] as Card[],
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, historyDayHeadTest: phone });

const url = import.meta.resolve("./HistoryDayHead.tsx");
const [{ HistoryDayHead }] = await loadWithStubs<[typeof import("./HistoryDayHead.tsx")]>(
  [url],
  stubImports([url], /^(react$|@wave\/)/, {
    "react-native": { View: '"view"' },
    "@/catalog/grid": { CELL: "8" },
    "@/catalog/CatalogLine": { CatalogLine: '"line"' },
    "@/catalog/CardChoiceRow": { CardChoiceRow: '"choice"' },
    "@/overlay/CardEntries": { CardEntries: '"entries"' },
    "@/overlay/flow": { useOverlayFlow: '() => "down"' },
    "@/overlay/overlay": {
      followUp: "(work) => work()",
      openOverlay: "(card) => void globalThis.historyDayHeadTest.cards.push(card)",
    },
    "@/motion/Press": { Press: '"press"' },
    "@/motion/measureRect": { measureRectNow: '() => "the title"' },
    "@/theme/useThemeColor": { useThemeColor: '() => "grey"' },
    "@/localisation/localisation": {
      useLocalisation: '() => ({ language: "en", strings: globalThis.historyDayHeadTest.strings })',
      currentLocalisation: "() => ({ strings: globalThis.historyDayHeadTest.strings })",
    },
    "./LibraryStore": {
      LibraryStore: `{ use: (read) => read({
        get listeningHistoryMonths() {
          globalThis.historyDayHeadTest.reads++;
          return globalThis.historyDayHeadTest.months;
        },
      }) }`,
    },
    "./runtime": { appRuntime: "{ runPromise: async (read) => read }" },
  }),
);

const month = (year: number, at: number, latestPlayId: number): ListeningHistoryMonth => ({
  start: new Date(year, at - 1, 1).getTime(),
  latestPlayId,
});

const draw = async (element: ReactElement): Promise<ReactTestRenderer> => {
  let screen!: ReactTestRenderer;
  await act(() => {
    screen = create(element);
  });
  return screen;
};
const all = (screen: ReactTestRenderer, type: string) => screen.root.findAllByType(type as never);
const head = (selecting: boolean, goTo: (id: number) => void = () => {}) =>
  draw(
    createElement(HistoryDayHead, {
      title: "December 14",
      time: new Date(2026, 11, 14, 20).getTime(),
      first: true,
      selecting,
      goTo,
    }),
  );

test("a tap reads the months then, and the one chosen goes to its latest play", async () => {
  phone.months = [month(2026, 12, 90), month(2026, 10, 40), month(2025, 12, 7)];
  const gone: number[] = [];
  const screen = await head(false, (id) => gone.push(id));
  const [press] = all(screen, "press");
  assert.equal(press!.props["accessibilityLabel"], "December 14, go to a month");
  // A heading to move between, which its label and tap still open: Android marks a pressable
  // header as both, so the day is one stop.
  assert.equal(press!.props["accessibilityRole"], "header");
  assert.equal(all(screen, "line")[0]!.props["header"], undefined);
  assert.equal(phone.reads, 0, "drawing the heading reads nothing");

  await act(async () => press!.props["onPress"]());
  assert.equal(phone.reads, 1);
  const card = phone.cards.pop()!;
  assert.deepEqual([card.label, card.anchor], ["Go to", "the title"]);
  let closed = 0;
  const shown = await draw(card.render(() => closed++));
  assert.deepEqual(
    all(shown, "choice").map(({ props }) => [props["label"], props["selected"]]),
    [
      ["December 2026", true],
      ["October 2026", false],
      ["December 2025", false],
    ],
  );
  all(shown, "choice")[1]!.props["onPress"]();
  assert.deepEqual([gone, closed], [[40], 1]);
});

test("while plays are being checked, a day is a plain heading that opens nothing", async () => {
  const screen = await head(true);
  assert.equal(all(screen, "press").length, 0);
  assert.equal(all(screen, "line")[0]!.props["header"], true);
});

test("with no play left to go to, no card opens", async () => {
  phone.months = [];
  const screen = await head(false);
  await act(async () => all(screen, "press")[0]!.props["onPress"]());
  assert.equal(phone.cards.length, 0);
});
