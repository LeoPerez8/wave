/** The History screen and route replacements, with the native list and router as boundaries. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { catalogueOf } from "@wave/core";
import {
  countingReanimated,
  loadWithStubs,
  stubImports,
  resetTimedAnimations,
  timedAnimations,
} from "../perf/renderHarness.ts";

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
  page: {
    rows,
    months,
    newer: false,
    older: false,
    loading: false,
    error: false,
    refresh: () => {
      phone.retries++;
    },
  },
  retries: 0,
  strings: catalogueOf("en"),
  renders: 0,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, historyNavigation: phone });
const url = import.meta.resolve("../app/settings/history.tsx");
const [{ default: History }] = await loadWithStubs<[typeof import("../app/settings/history.tsx")]>(
  [url],
  {
    ...stubImports(
      [url, import.meta.resolve("./HistoryMonthSelector.tsx"), import.meta.resolve("./routes.ts")],
      /^(react$|@\/motion\/MotionSlot$|@wave\/|@\/library\/(HistoryMonthSelector|routes)$|\.\/routes$|@\/catalog\/grid$|@\/settings\/historyDayHandoff$)/,
      {
        "react-native": {
          ActivityIndicator: '"spinner"',
          View: '"view"',
          useWindowDimensions: "() => ({ height: 780 })",
        },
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
        "@/motion/Crossfade": { Crossfade: "({ children }) => children" },
        "@/songs/SongList": { SongList: '"list"' },
        "@/library/HistoryDayHead": { HistoryDayHead: '"dayHead"' },
        "@/motion/pageFlight": {
          usePageFlight: '() => globalThis.historyNavigation.params.flight ?? ""',
          withFlight: "(query) => query",
        },
        "@/motion/flightScene": { FlightStage: '"stage"' },
        "@/motion/FlightLayer": {
          useFlightHeading: '(flight) => (flight === "" ? "" : "rest")',
          useFlightProgress: "() => ({ get: () => 1 })",
        },
        "@/components/Text": { Text: '"text"' },
        "@/components/IconButton": { IconButton: '"button"' },
        "@/components/TextButton": { TextButton: '"retry"' },
        "@/motion/Press": { Press: '"press"' },
        "@/selection/useListSelection": { useListSelection: "() => ({ selecting: false })" },
        "@/localisation/localisation": {
          useLocalisation:
            '() => { globalThis.historyNavigation.renders++; return { language: "en", strings: globalThis.historyNavigation.strings }; }',
        },
      },
    ),
    "react-native-reanimated": countingReanimated,
  },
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
  return {
    step,
    title,
    visible,
    list,
    update: () => act(() => screen.update(createElement(History))),
    close: () => act(() => screen.unmount()),
  };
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

test("a short search replaces loading with one retry and eases the footer closed on success", async () => {
  phone.params = {};
  phone.query = "song";
  const original = phone.page;
  phone.page = { ...original, rows: [], loading: true };
  const history = await draw();
  let footer!: ReactTestRenderer;
  try {
    act(() => {
      footer = create(history.list().ListFooterComponent);
    });
    const measure = (height: number) =>
      footer.root
        .find((node) => typeof node.type === "string" && typeof node.props.onLayout === "function")
        .props.onLayout({ nativeEvent: { layout: { height } } });
    const show = async (loading: boolean, error: boolean) => {
      phone.page = { ...phone.page, loading, error };
      await history.update();
      act(() => footer.update(history.list().ListFooterComponent));
    };
    resetTimedAnimations();
    assert.equal(footer.root.findAllByType("spinner" as never).length, 1);
    measure(20);
    assert.equal(timedAnimations(), 0);
    await show(true, true);
    assert.equal(footer.root.findAllByType("spinner" as never).length, 0);
    footer.root.findByType("retry" as never).props.onPress();
    assert.equal(phone.retries, 1);
    measure(68);
    await show(true, false);
    assert.equal(footer.root.findAllByType("retry" as never).length, 0);
    measure(20);
    await show(false, false);
    measure(0);
    assert.equal(timedAnimations(), 3);
  } finally {
    act(() => footer?.unmount());
    await history.close();
    phone.query = "";
    phone.page = original;
  }
});

test("the day a calendar's square opened lights once its list is there, and no other way in does", async () => {
  const lit = (screen: ReactTestRenderer) =>
    screen.root
      .findAllByType("dayHead" as never)
      .map(({ props }) => props.lit)
      .filter((day) => day !== undefined).length;
  const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  const at = String(months[0]!.latestPlayId);
  for (const [params, expected] of [
    [{ at }, 0],
    [{ at, flight: "page:1" }, 1],
  ] as const) {
    phone.params = params;
    let screen!: ReactTestRenderer;
    await act(async () => {
      screen = create(createElement(History));
    });
    await settled();
    assert.equal(lit(screen), expected);
    await act(async () => screen.unmount());
  }
  phone.params = {};
});
