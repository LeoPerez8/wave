import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  armAnchoredMenu,
  listenForAnchoredMenu,
  openArmedAnchoredMenu,
} from "../motion/menuRequest.ts";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// expo-router's tab triggers read the navigation state, so every tab on the
// bar renders on every navigation. A tab switch changes the look of two tabs,
// the one left and the one shown; only those are drawn again (#1439).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = {
  bar: ["index", "library", "albums", "search"],
  focused: "index",
  /** Bumped on every navigation, as expo-router's navigation state changes. */
  version: 0,
  listeners: new Set<() => void>(),
  drawn: [] as string[],
  presses: new Map<string, (event: unknown) => void>(),
  triggered: [] as string[],
  searchFocus: 0,
  listenForAnchoredMenu,
  editorOpens: 0,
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

const [{ TabBar }] = await loadWithStubs<[typeof import("./TabBar.tsx")]>(
  [import.meta.resolve("./TabBar.tsx")],
  {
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
    "@/catalog/cards/CardParts": stubModule(`export const ChangedDot = "dot";`),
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
      `const localisation = { strings: { tabBar: { edit: "Edit", editHint: "Hint" }, settings: { settings: "Settings", pages: { versionHistory: "Version History" } }, collaboration: { waiting: "Invites waiting" } } };
       export const useLocalisation = () => localisation;`,
    ),
    // Records each tab drawn, by its label, and its latest tap handler.
    "@/motion/Press": stubModule(
      `import { useEffect } from ${react};
       export const Press = (props) => {
         const { menuRequestId, onMenuRequest } = props;
         useEffect(() => {
           if (menuRequestId && onMenuRequest)
             return ${t}.listenForAnchoredMenu(menuRequestId, onMenuRequest);
         }, [menuRequestId, onMenuRequest]);
         ${t}.drawn.push(props.accessibilityLabel);
         ${t}.presses.set(props.accessibilityLabel, props.onPress);
         return props.children;
       };`,
    ),
    "@/perf/perf": stubModule(`export const useRenderCount = () => {};`),
    "@/search/glyphFlight": stubModule("export const searchButtonGlyph = { current: null };"),
    "@/search/focusRequest": stubModule(
      `export const requestSearchFocus = () => { ${t}.searchFocus++; };`,
    ),
    "@/settings/tabBar": stubModule(`import { useSyncExternalStore } from ${react};
       const subscribe = (listener) => {
         ${t}.listeners.add(listener);
         return () => ${t}.listeners.delete(listener);
       };
       export const useTabBar = () => useSyncExternalStore(subscribe, () => ${t}.bar);`),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = (name) => name;`),
    "./chrome": stubModule(
      `export const BACKDROP = { tabs: "tabs" };
       export const chrome = { tabBar: 64, gap: 8 };`,
    ),
    "./onFloatingChrome": stubModule(`export const OnFloatingChrome = ({ children }) => children;`),
    "./TabBarEditor": stubModule(`export const openTabBarEditor = () => { ${t}.editorOpens++; };`),
    "./TabBarCard": stubModule(`export const openTabBarCard = () => {};`),
    "@/lib/timingRouter": stubModule(`export const router = { push: () => {} };`),
    "./tabs": stubModule(`export const tabLook = (name) => ({ label: name, icon: "Icon" });`),
    "./tabScreens": stubModule(
      `export const nativeTabs = null; export const TAB_SCREENS = { uiSwitch: false };`,
    ),
    "@/settings/longPressDelay": stubModule(`export const useLongPressDelayMs = () => 400;`),
    "react-native-gesture-handler": stubModule(
      `import { createElement } from ${react};
       export const GestureDetector = (props) => createElement("Detector", props, props.children);
       export const GestureStateManager = { fail: () => {} };
       export const usePanGesture = (config) => config;
       export const useManualGesture = () => ({});`,
    ),
    "react-native-worklets": stubModule(
      `export const scheduleOnRN = (fn, ...args) => fn(...args);`,
    ),
    "@/lib/timing": stubModule(
      `export const activeTiming = () => null;
       export const timingUiStarted = () => {};`,
    ),
  },
);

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
  await act(() => {
    renderer = create(createElement(TabBar, { onTabTap: onTabTap as never }));
  });
  return { root: renderer!.root, close: () => act(() => renderer!.unmount()) };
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

test("Layout's Tab bar request opens the editor once when Home gains focus", async () => {
  const bar = await drawn();
  try {
    await act(() => navigate("library"));
    armAnchoredMenu("layout-tab-bar");
    assert.equal(harness.editorOpens, 0);
    await act(() => navigate("index"));
    openArmedAnchoredMenu("layout-tab-bar");
    assert.equal(harness.editorOpens, 1);
    openArmedAnchoredMenu("layout-tab-bar");
    assert.equal(harness.editorOpens, 1);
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

test("at large text every tab name grows to the one size the longest has room for", async () => {
  const phone = globalThis as { waveFontScale?: number };
  // Past Android's largest, as these tabs' names are short.
  phone.waveFontScale = 3;
  const bar = await drawn();
  try {
    const sizes = bar.root
      .findAll((node) => typeof node.type === "string" && BAR.includes(node.children[0] as string))
      .map((name) => Object.assign({}, ...[name.props.style].flat(9)) as { fontSize: number })
      .map(({ fontSize }) => fontSize);
    assert.equal(sizes.length, BAR.length - 1);
    assert.ok(sizes[0]! > 12 && sizes[0]! < 36, String(sizes[0]));
    assert.equal(new Set(sizes).size, 1);
  } finally {
    await bar.close();
    delete phone.waveFontScale;
  }
});

test("an answered invite's dot fades out before it goes (#3310)", async (test) => {
  test.mock.timers.enable({ apis: ["setTimeout"] });
  const bar = await drawn();
  const dots = () => bar.root.findAll((node) => (node.type as unknown) === "dot").length;
  try {
    assert.equal(dots(), 0);
    await act(() => setInvitesWaiting(true));
    assert.equal(dots(), 1);
    await act(() => setInvitesWaiting(false));
    assert.equal(dots(), 1, "on its way out");
    await act(() => test.mock.timers.tick(1000));
    assert.equal(dots(), 0);
  } finally {
    setInvitesWaiting(false);
    await bar.close();
  }
});

test("an edited bar keeps the tabs that stay, so they slide to their new places (#3310)", async () => {
  const bar = await drawn();
  const cells = () =>
    bar.root.findAll((node) => typeof node.type === "string" && node.props["entering"]);
  try {
    const [home, library] = cells();
    await act(() => {
      harness.bar = ["index", "artists", "library"];
      for (const listener of harness.listeners) listener();
    });
    const after = cells();
    assert.equal(after.length, 3, "Search's pill left with it");
    assert.equal(after[0], home);
    assert.equal(after[2], library);
    assert.equal(typeof after[2]!.props["layout"], "function");
  } finally {
    harness.bar = BAR;
    await bar.close();
  }
});

test("each pill catches its touches behind its tabs, so what is under the bar never hears them", async () => {
  const bar = await drawn();
  try {
    const shields = bar.root.findAllByType("Detector" as never);
    assert.equal(shields.length, 2, "the tabs' pill and Search's");
    for (const { props, parent } of shields) {
      assert.equal(props.gesture.enabled, undefined);
      assert.ok(props.gesture.minDistance > 10_000, "it never activates");
      const shield = parent!.parent!;
      const pill = shield.parent!;
      const at = pill.children.indexOf(shield);
      assert.ok(at >= 0 && at < pill.children.length - 1, "under the tabs, whose presses go on");
    }
  } finally {
    await bar.close();
  }
});
