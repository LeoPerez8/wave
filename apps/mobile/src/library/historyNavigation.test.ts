/** The History screen and route replacements, with the native list and router as boundaries. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { catalogueOf } from "@wave/core";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const months = [11, 9, 8].map((month, i) => ({
  start: new Date(2025, month, 1).getTime(),
  latestPlayId: 6 - i * 2,
}));
const now = new Date(2026, 0, 15, 12).getTime();
const rows = months.flatMap(({ start, latestPlayId }) =>
  [0, 1].map((i) => ({
    id: latestPlayId - i,
    startedAt: start + (2 - i) * 60_000,
    listenedMs: 90_000,
    durationMs: 240_000,
  })),
);
const phone = {
  params: {} as Record<string, string>,
  query: "",
  page: { rows, months, newer: false, older: false, loading: false },
  strings: catalogueOf("en"),
  renders: 0,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, historyNavigation: phone });
const url = import.meta.resolve("../app/settings/history.tsx");
const [{ default: History }] = await loadWithStubs<[typeof import("../app/settings/history.tsx")]>(
  [url],
  stubImports(
    [url, import.meta.resolve("./HistoryMonthSelector.tsx"), import.meta.resolve("./routes.ts")],
    /^(react$|@wave\/|@\/library\/(HistoryMonthSelector|routes)$|\.\/routes$|@\/catalog\/grid$)/,
    {
      "react-native": { View: '"view"', useWindowDimensions: "() => ({ height: 780 })" },
      "expo-router": { useLocalSearchParams: "() => globalThis.historyNavigation.params" },
      "@/lib/timingRouter": {
        router: "{ replace: ({ params }) => { globalThis.historyNavigation.params = params; } }",
      },
      "@/settings/SettingsPage": { SettingsEditorScreen: '"settings"' },
      "@/library/FindInPlaylist": {
        FindFrame: '"frame"',
        useFindInLegendList: "() => ({ query: globalThis.historyNavigation.query })",
      },
      "@/library/useListeningHistory": {
        useListeningHistory: "() => globalThis.historyNavigation.page",
      },
      "@/songs/SongList": { SongList: '"list"' },
      "@/components/Text": { Text: '"text"' },
      "@/components/IconButton": { IconButton: '"button"' },
      "@/motion/MotionSlot": { MotionSlot: "({children})=>children" },
      "@/motion/Press": { Press: '"press"' },
      "@/selection/useListSelection": { useListSelection: "() => ({ selecting: false })" },
      "@/localisation/localisation": {
        useLocalisation:
          '() => { globalThis.historyNavigation.renders++; return { language: "en", strings: globalThis.historyNavigation.strings }; }',
      },
    },
  ),
);

const draw = async () => {
  let screen!: ReactTestRenderer;
  const open = async () => {
    await act(async () => {
      screen?.unmount();
      screen = create(createElement(History));
    });
  };
  await open();
  const list = () => screen.root.findByType("list" as never).props;
  const title = () => screen.root.findByType("press" as never).props.accessibilityLabel;
  const visible = async (index: number) =>
    act(() => list().onFirstVisibleItemChanged({ index, item: list().data[index] }));
  const step = async (direction: number) => {
    const button = screen.root.findAllByType("button" as never)[direction]!;
    assert.equal(button.props.disabled, false);
    button.props.onPress();
    await open();
    const { initialScrollIndex, anchoredEndSpace, data } = list();
    assert.equal(initialScrollIndex.viewPosition, 0);
    assert.equal(data[initialScrollIndex.index].kind, "day");
    // Even a month with just two plays must have enough scroll range to reach the top.
    assert.equal(anchoredEndSpace.anchorIndex, initialScrollIndex.index);
    await visible(initialScrollIndex.index);
    return data[initialScrollIndex.index + 1].play.id;
  };
  return { step, title, visible, list, close: () => act(() => screen.unmount()) };
};

test("Previous twice and Next open the selected day at the top, even at the end", async () => {
  phone.params = {};
  const history = await draw();
  assert.equal(history.title(), "December 2025");
  assert.equal(await history.step(0), 4);
  assert.equal(history.title(), "October 2025");
  assert.equal(await history.step(0), 2);
  assert.equal(history.title(), "September 2025");
  assert.equal(await history.step(1), 4);
  assert.equal(history.title(), "October 2025");
  await history.close();
});

test("Go to this moment still centres the chosen play", async () => {
  phone.params = { at: "4" };
  const history = await draw();
  const { data, initialScrollIndex } = history.list();
  assert.equal(data[initialScrollIndex.index].play.id, 4);
  assert.equal(initialScrollIndex.viewPosition, 0.5);
  await history.close();
});

test("Find keeps one month label while paging and follows the first play both ways", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now });
  phone.params = {};
  phone.query = "song";
  phone.page.loading = true;
  const history = await draw();
  assert.equal(history.title(), "December 2025");
  assert.equal(history.list().data[0].title, "1");
  await history.visible(1);
  const before = phone.renders;
  await history.visible(2);
  assert.equal(phone.renders, before);
  await history.visible(3);
  assert.equal(history.title(), "October 2025");
  await history.visible(2);
  assert.equal(history.title(), "December 2025");
  await history.close();
  phone.page.loading = false;
  phone.query = "";
});

test("day headings total time heard only for complete days", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now });
  phone.params = {};
  phone.page.newer = true;
  phone.page.older = true;
  const history = await draw();
  const { data } = history.list();
  assert.equal(data[0].title, "1");
  assert.equal(data[3].title, "October 1, 2025 · 3 min");
  assert.equal(data[6].title, "September 1, 2025");
  await history.close();
  phone.page.newer = false;
  phone.page.older = false;
});
