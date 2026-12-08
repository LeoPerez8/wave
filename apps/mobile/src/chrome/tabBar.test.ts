import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// expo-router's tab triggers read the navigation state, so every tab on the
// bar renders on every navigation. A tab switch changes the look of two tabs,
// the one left and the one shown; only those are drawn again (#1439).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = {
  focused: "index",
  /** Bumped on every navigation, as expo-router's navigation state changes. */
  version: 0,
  listeners: new Set<() => void>(),
  drawn: [] as string[],
  presses: new Map<string, (event: unknown) => void>(),
  triggered: [] as string[],
  searchFocus: 0,
  bar: ["index", "library", "albums", "search"],
  /** Search's row as last drawn (whether with the round pill, and how far it's lifted), and its mounts. */
  row: null as { back: boolean; lift: number } | null,
  rowMounts: 0,
  /** Whether a received invite waits in the Library. */
  invitesWaiting: false,
  invitesListeners: new Set<() => void>(),
};
Object.assign(globalThis, { __tabBarTest: harness });

const navigate = (focused: string): void => {
  harness.focused = focused;
  harness.version++;
  for (const listener of harness.listeners) listener();
};

const setInvitesWaiting = (waiting: boolean): void => {
  harness.invitesWaiting = waiting;
  for (const listener of harness.invitesListeners) listener();
};

const react = JSON.stringify(import.meta.resolve("react"));
const t = "globalThis.__tabBarTest";
const BAR = harness.bar;

const [{ TabBar }, { followShownTab }] = await loadWithStubs<
  [typeof import("./TabBar.tsx"), typeof import("./searchShown.ts")]
>([import.meta.resolve("./TabBar.tsx"), import.meta.resolve("./searchShown.ts")], {
  ...nativeStubs(),
  "expo-router/ui": stubModule(
    `import { useSyncExternalStore } from ${react};
       const subscribe = (listener) => {
         ${t}.listeners.add(listener);
         return () => ${t}.listeners.delete(listener);
       };
       export const useTabTrigger = ({ name }) => {
         const version = useSyncExternalStore(subscribe, () => ${t}.version);
         return {
           triggerProps: {
             isFocused: ${t}.focused === name,
             onPress: () => ${t}.triggered.push("press " + name + " " + version),
           },
           switchTab: (to) => ${t}.triggered.push("switch " + to + " " + version),
         };
       };`,
  ),
  "react-native-safe-area-context": stubModule(
    `const insets = { top: 0, bottom: 0, left: 0, right: 0 };
       export const useSafeAreaInsets = () => insets;`,
  ),
  "@/lib/renderCost": stubModule(`export const useRenderCost = () => {};`),
  "@/catalog/grid": stubModule(`export const CELL = 8; export const grid = { margin: 16 };`),
  "@/catalog/cards/CardParts": stubModule(`export const ChangedDot = () => null;`),
  "@/collaboration/invites": stubModule(
    `import { useSyncExternalStore } from ${react};
       const subscribe = (listener) => {
         ${t}.invitesListeners.add(listener);
         return () => ${t}.invitesListeners.delete(listener);
       };
       export const useInvitesWaiting = (shown = true) =>
         useSyncExternalStore(subscribe, () => shown && ${t}.invitesWaiting);`,
  ),
  "@/glass/Glass": stubModule(`export const Glass = () => null;`),
  "@/localisation/localisation": stubModule(
    `const localisation = { strings: { tabBar: { edit: "Edit", editHint: "Hint", backTo: (tab) => "Back to " + tab }, settings: { settings: "Settings", pages: { versionHistory: "Version History" } }, collaboration: { waiting: "Invites waiting" } } };
       export const useLocalisation = () => localisation;`,
  ),
  // Records each tab drawn, by its label, and its latest tap handler.
  "@/motion/Press": stubModule(
    `export const Press = (props) => {
         ${t}.drawn.push(props.accessibilityLabel);
         ${t}.presses.set(props.accessibilityLabel, props.onPress);
         return props.children;
       };`,
  ),
  "@/perf/perf": stubModule(`export const useRenderCount = () => {};`),
  "@/search/focusRequest": stubModule(
    `export const requestSearchFocus = () => { ${t}.searchFocus++; };`,
  ),
  "@/settings/tabBar": stubModule(`export const useTabBar = () => ${t}.bar;`),
  "@/search/SearchBarRow": stubModule(
    `import { useEffect } from ${react};
       export const SearchBarRow = ({ back, lift = 0 }) => {
         ${t}.row = { back: back != null, lift };
         useEffect(() => { ${t}.rowMounts++; return () => { ${t}.row = null; }; }, []);
         return back ?? null;
       };`,
  ),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = (name) => name;`),
  "./chrome": stubModule(
    `export const BACKDROP = { tabs: "tabs" };
       export const chrome = { tabBar: 64, gap: 8 };
       export const SEARCH_OVER_SELECTION = 72;`,
  ),
  "./onFloatingChrome": stubModule(`export const OnFloatingChrome = ({ children }) => children;`),
  "./TabBarEditor": stubModule(`export const openTabBarEditor = () => {};`),
  "./TabBarCard": stubModule(`export const openTabBarCard = () => {};`),
  "@/lib/timingRouter": stubModule(`export const router = { push: () => {} };`),
  "./tabs": stubModule(`export const tabLook = (name) => ({ label: name, icon: "Icon" });`),
  "./tabScreens": stubModule(`export const TAB_SCREENS = { uiSwitch: false };`),
  "@/settings/longPressDelay": stubModule(`export const useLongPressDelayMs = () => 400;`),
  "react-native-gesture-handler": stubModule(
    `export const GestureDetector = ({ children }) => children;
       export const GestureStateManager = { fail: () => {} };
       export const useManualGesture = () => ({});`,
  ),
  "react-native-worklets": stubModule(`export const scheduleOnRN = (fn, ...args) => fn(...args);`),
  "@/lib/timing": stubModule(
    `export const activeTiming = () => null;
       export const timingUiStarted = () => {};`,
  ),
});

const taps: string[] = [];
const onTabTap = (
  to: string,
  trigger: { switchTab: (to: string, o: object) => void; press: () => void },
) => {
  taps.push(to);
  trigger.switchTab(to, {});
  trigger.press();
};

const drawn = async () => {
  navigate("index");
  let renderer: ReactTestRenderer | undefined;
  const draw = (selecting: boolean) =>
    createElement(TabBar, { onTabTap: onTabTap as never, selecting });
  await act(() => {
    renderer = create(draw(false));
  });
  return {
    close: () => act(() => renderer!.unmount()),
    select: (selecting: boolean) => act(() => renderer!.update(draw(selecting))),
    empty: () => renderer!.toJSON() === null,
  };
};

test("a tab switch draws again only the tab left and the tab shown", async () => {
  const bar = await drawn();
  try {
    assert.deepEqual(harness.drawn.toSorted(), BAR.toSorted());
    harness.drawn.length = 0;
    await act(() => navigate("library"));
    assert.deepEqual(harness.drawn.toSorted(), ["index", "library"]);
    harness.drawn.length = 0;
    await act(() => navigate("search"));
    assert.deepEqual(harness.drawn.toSorted(), ["library", "search"]);
    harness.drawn.length = 0;
    // A navigation that keeps the tab (a push over the tabs) draws none.
    await act(() => navigate("search"));
    assert.deepEqual(harness.drawn, []);
  } finally {
    await bar.close();
  }
});

test("a tab not drawn again still taps with its trigger as it is now", async () => {
  const bar = await drawn();
  try {
    await act(() => navigate("library"));
    await act(() => navigate("search"));
    harness.triggered.length = 0;
    taps.length = 0;
    // Albums was last drawn at the first navigation; its trigger has moved on since.
    await act(() => harness.presses.get("albums")!({}));
    assert.deepEqual(taps, ["albums"]);
    assert.deepEqual(harness.triggered, [
      `switch albums ${harness.version}`,
      `press albums ${harness.version}`,
    ]);
  } finally {
    await bar.close();
  }
});

test("tapping Search asks for its field's focus, when it switches and when it's re-tapped", async () => {
  const bar = await drawn();
  try {
    harness.searchFocus = 0;
    harness.triggered.length = 0;
    await act(() => harness.presses.get("search")!({}));
    assert.equal(harness.searchFocus, 1);
    await act(() => navigate("search"));
    // On screen now: the tap is a re-tap, and it still brings the keyboard up.
    await act(() => harness.presses.get("search")!({}));
    assert.equal(harness.searchFocus, 2);
    // Other tabs never ask for it.
    await act(() => harness.presses.get("library")!({}));
    assert.equal(harness.searchFocus, 2);
  } finally {
    await bar.close();
  }
});

test("while an invite waits, the Library tab reads so, and no other tab draws again", async () => {
  const bar = await drawn();
  try {
    harness.drawn.length = 0;
    await act(() => setInvitesWaiting(true));
    assert.deepEqual(harness.drawn, ["library, Invites waiting"]);
    harness.drawn.length = 0;
    await act(() => setInvitesWaiting(false));
    assert.deepEqual(harness.drawn, ["library"]);
  } finally {
    setInvitesWaiting(false);
    await bar.close();
  }
});

test("on Search the bar is a round pill read as the way back to the tab shown before", async () => {
  followShownTab("albums");
  const bar = await drawn();
  try {
    harness.drawn.length = 0;
    await act(() => followShownTab("search"));
    assert.deepEqual(harness.drawn, ["Back to albums"]);
    harness.drawn.length = 0;
    // Leaving Search puts today's bar back.
    await act(() => followShownTab("library"));
    assert.deepEqual(harness.drawn.toSorted(), BAR.toSorted());
  } finally {
    await bar.close();
  }
});

test("with Search off the bar, the bar keeps its tabs", async () => {
  harness.bar = ["index", "library", "albums"];
  const bar = await drawn();
  try {
    harness.drawn.length = 0;
    await act(() => followShownTab("search"));
    assert.ok(!harness.drawn.some((label) => label.startsWith("Back to")));
  } finally {
    await act(() => followShownTab("index"));
    await bar.close();
    harness.bar = BAR;
  }
});

test("selecting on Search keeps its field and pills, without the round pill, over the selection bar", async () => {
  followShownTab("albums");
  const bar = await drawn();
  try {
    await act(() => followShownTab("search"));
    const mounts = harness.rowMounts;
    await bar.select(true);
    assert.deepEqual(harness.row, { back: false, lift: 72 });
    await bar.select(false);
    assert.deepEqual(harness.row, { back: true, lift: 0 });
    // The same field throughout, so its text and keyboard stay.
    assert.equal(harness.rowMounts, mounts);
  } finally {
    await act(() => followShownTab("index"));
    await bar.close();
  }
});

test("selecting on another tab, the bar steps aside for the selection bar", async () => {
  const bar = await drawn();
  try {
    await act(() => followShownTab("library"));
    await bar.select(true);
    assert.ok(bar.empty());
    await bar.select(false);
    assert.ok(!bar.empty());
  } finally {
    await act(() => followShownTab("index"));
    await bar.close();
  }
});
