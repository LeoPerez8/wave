import assert from "node:assert/strict";
import { test } from "node:test";
import { CHILD_STATE, useRouteCache } from "expo-router/build/react-navigation/core/useRouteCache";
import { RootNavigationStateContext } from "expo-router/build/react-navigation/core/RootNavigationStateContext";
import { createElement, use, useState, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { parseTabScreens } from "@wave/core";

import { useScreenKey } from "../lib/screenKey.ts";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

import { tabModeFor, usesNativeTabHost } from "./tabMode.ts";

// A tab switch hands every kept tab to the tab renderer again: expo-router's `TabSlot` renders
// on each navigation and calls each tab's `descriptor.render()`, which returns new elements,
// and in a bundle that freezes hidden tabs, react-native-screens lets the tab being left render
// once more before it freezes (`DelayedFreeze`). A kept tab whose route, nested state and options
// are as they were isn't rendered for it, shown or hidden; one whose nested route or options
// changed is (#1534). A weak phone's hidden tabs freeze (#1557), and its nested routes and
// re-taps work as a strong phone's do.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = {
  screens: [] as string[],
  causes: [] as string[],
  /** Each tab screen's render: its name and the screen key it read. */
  keys: [] as [string, string | undefined][],
  /** The tabs whose screen is frozen now. */
  frozen: new Set<string>(),
  frozenNow: (): string[] => KEPT.filter((name) => harness.frozen.has(name)),
};
Object.assign(globalThis, { __tabRendersTest: harness });

const [{ renderTabScreens }, ui] = await loadWithStubs<
  [typeof import("./tabScreens.tsx"), typeof import("./uiTabSwitch.ts")]
>([import.meta.resolve("./tabScreens.tsx"), import.meta.resolve("./uiTabSwitch.ts")], {
  ...nativeStubs(),
  // Use Screen's own freeze boundary. The native host receives only the activity states
  // that make it past that boundary, even when the route has already changed.
  "react-native-screens": stubModule(
    `import { createElement, useLayoutEffect } from ${JSON.stringify(import.meta.resolve("react"))};
       import delayed from ${JSON.stringify(import.meta.resolve("react-native-screens/lib/commonjs/components/helpers/DelayedFreeze.js"))};
       const NativeScreen = ({ name, activityState, children }) => {
         useLayoutEffect(() => {
           globalThis.__tabRendersTest.frozen.delete(name);
           return () => { globalThis.__tabRendersTest.frozen.add(name); };
         }, [name]);
         return createElement("native-screen", { name, activityState }, children);
       };
       export const Screen = ({ activityState, freezeOnBlur, shouldFreeze, children }) => {
         const freeze = freezeOnBlur && (shouldFreeze ?? activityState === 0);
         // The tab's content, or under the view that hides an overlaid Home (#1572).
         const name = children.props.name ?? children.props.children.props.name;
         return createElement(delayed.default, { freeze },
           createElement(NativeScreen, { name, activityState }, children));
       };`,
  ),
  "@/lib/renderCost": stubModule(`
    export const RenderCost = ({ name, cause, children }) => {
      if (cause) globalThis.__tabRendersTest.causes.push(name + " " + cause);
      return children;
    };
  `),
  "@/pageGradient/PageGradient": stubModule(
    `export const PageGradientScope = ({ children }) => children;`,
  ),
  "@/perf/perf": stubModule(
    `export const PERF_ENABLED = false;
       export const perfMark = () => {};
       export const registerPerfMeta = () => {};`,
  ),
  "@/motion/pageFlight": stubModule(`export const openedByFlight = () => false, FADES_IN = {};`),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#000000";`),
  "@/lib/timingRouter": stubModule(`export const router = { prefetch: () => {} };`),
  "@/lib/timing": stubModule(
    `export const timingCommitting = () => {};
       export const activeTiming = () => null;
       export const timingUiStarted = () => {};`,
  ),
  "@/glass/phoneEffects": stubModule(
    `export const measuredVerdict = () => null; export const usePhoneEffects = () => "full";`,
  ),
});

test("Android keeps Core's default tab mode unless a bundle opts into ui-switch (#2346)", () => {
  // The fast-profile A/B (docs/performance/2254-fast-ab.md) found ui-switch slower than main.
  assert.equal(tabModeFor("android", undefined), undefined);
  assert.equal(tabModeFor("ios", undefined), undefined);
  assert.equal(tabModeFor("android", "ui-switch"), "ui-switch");
  assert.equal(usesNativeTabHost("android", true), true);
  assert.equal(usesNativeTabHost("ios", true), false);
});

/** How a phone drawing the simple effects keeps its hidden tabs. */
const WEAK = parseTabScreens(undefined, "simple");

type NestedState = { readonly index: number; readonly routes: readonly { name: string }[] };
type TabRoute = {
  readonly key: string;
  readonly name: string;
  readonly params?: Readonly<Record<string, string | undefined>>;
  readonly path?: string;
  readonly state?: NestedState;
};
type NavigatorState = { readonly index: number; readonly routes: readonly TabRoute[] };

/** A tab's screen: counts its renders. */
function TabScreen({ name, nested }: { name: string; nested: NestedState | undefined }) {
  harness.screens.push(name);
  harness.keys.push([name, useScreenKey()]);
  return createElement("screen", { name, depth: nested?.routes.length ?? 1 });
}

/** The tabs that hold a stack of their own, as Library and each section tab do. */
const STACKED: ReadonlySet<string> = new Set(["library", "albums"]);

/**
 * A tab's own stack, as expo-router's navigators read their state (`useNavigationBuilder`): from
 * the whole root state (`RootNavigationStateContext`), a new object on every navigation, which
 * reaches it past any memo above. Each render of it renders its screens' layouts again.
 */
function NestedStack({ name }: { name: string }) {
  const root = use(RootNavigationStateContext) as unknown as NavigatorState;
  const nested = root.routes.find((each) => each.name === name)?.state;
  return createElement(TabScreen, { name, nested });
}

/**
 * expo-router's headless tabs as they render: on every navigation the descriptors are built
 * anew, each with fresh options and a `render()` returning fresh elements, while each route
 * keeps its object (and navigation its helpers) while it holds the same key, name and params.
 */
function TabsNavigator({
  state,
  options,
  renderFn,
}: {
  state: NavigatorState;
  options: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  renderFn: ReturnType<typeof renderTabScreens>;
}) {
  const [navigation] = useState(() => new Map<string, object>());
  const [loaded] = useState(() => new Set<string>());
  const focused = state.routes[state.index]!;
  loaded.add(focused.key);
  // expo-router's own route cache (its copy of react-navigation's): each route keeps its object
  // while key, name and params hold, and carries its nested state under `CHILD_STATE`. A rename
  // or a change there fails these tests rather than every push inside a kept tab.
  const routes = useRouteCache(state.routes as never);
  const children: ReactNode[] = state.routes.map((route, index) => {
    const nested = route.state;
    const proxy = routes[index]!;
    if (!navigation.has(route.key)) navigation.set(route.key, {});
    const element = STACKED.has(route.name)
      ? createElement(NestedStack, { name: route.name })
      : createElement(TabScreen, { name: route.name, nested });
    const descriptor = {
      route: proxy,
      navigation: navigation.get(route.key)!,
      options: { ...options[route.name] },
      render: () => element,
    };
    return createElement(
      "slot",
      { key: route.key },
      renderFn(descriptor as never, {
        index,
        isFocused: state.index === index,
        loaded: loaded.has(route.key),
        detachInactiveScreens: true,
      }),
    );
  });
  // The container hands the root state down by context; a navigation makes a new one.
  return createElement(
    RootNavigationStateContext.Provider,
    { value: state as never },
    createElement("tabs", null, children),
  );
}

const KEPT = ["index", "library", "albums"] as const;
const route = (name: string, extra: Partial<TabRoute> = {}): TabRoute => ({
  key: `${name}-key`,
  name,
  ...extra,
});
const ROUTES: readonly TabRoute[] = KEPT.map((name) => route(name));

test("a quick Playlists then Search detaches Playlists before it can freeze again (#2232)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const names = ["index", "playlists", "search"];
  const routes = names.map((name) => route(name));
  const renderFn = renderTabScreens(names, WEAK);
  let renderer!: ReactTestRenderer;
  const show = (index: number) =>
    act(() => {
      const next = createElement(TabsNavigator, {
        state: { routes, index },
        options: {},
        renderFn,
      });
      if (renderer) renderer.update(next);
      else renderer = create(next);
    });
  const active = () =>
    renderer.root
      .findAllByType("native-screen" as never)
      .filter((node) => node.props.activityState === 2)
      .map((node) => node.props.name);
  try {
    await show(0);
    await act(() => t.mock.timers.tick(1));
    assert.deepEqual(active(), ["index"]);
    await show(1);
    assert.deepEqual(active(), ["playlists"]);
    // Search commits before the timer from showing Playlists gets a turn.
    await show(2);
    assert.deepEqual(active(), ["search"]);
    await act(() => t.mock.timers.tick(1));
    assert.deepEqual(active(), ["search"]);
    // Both hidden tabs should still freeze, and another burst can end on either one.
    assert.ok(harness.frozen.has("playlists"));
    assert.ok(harness.frozen.has("index"));
    for (const index of [1, 0, 1, 2, 0]) {
      await show(index);
      assert.deepEqual(active(), [names[index]]);
    }
    await act(() => t.mock.timers.tick(1));
    assert.deepEqual(active(), ["index"]);
    assert.ok(harness.frozen.has("search"));
  } finally {
    await act(() => renderer.unmount());
  }
});

const mount = async (screens?: typeof WEAK, attached?: readonly string[]) => {
  const renderFn = renderTabScreens(KEPT, screens, attached);
  let renderer: ReactTestRenderer | undefined;
  let options: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {};
  let state: NavigatorState = { index: 0, routes: ROUTES };
  const draw = async () => {
    const element = createElement(TabsNavigator, { state, options, renderFn });
    await act(async () => {
      if (renderer) renderer.update(element);
      else renderer = create(element);
    });
    // Lets a hidden screen's freeze, a timer later, settle.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  };
  await draw();
  return {
    show: async (name: string) => {
      state = { ...state, index: state.routes.findIndex((each) => each.name === name) };
      await draw();
    },
    change: async (name: string, next: Partial<TabRoute>) => {
      state = {
        ...state,
        routes: state.routes.map((each) => (each.name === name ? { ...each, ...next } : each)),
      };
      await draw();
    },
    setOptions: async (name: string, next: Readonly<Record<string, unknown>>) => {
      options = { ...options, [name]: next };
      await draw();
    },
    /** How many screens deep [name]'s tab is, as its screen last rendered it. */
    depth: (name: string): unknown =>
      renderer!.root.findAll(
        (node) => node.type === ("screen" as never) && node.props.name === name,
      )[0]?.props.depth,
    /** Each tab's own view, its style as the UI thread would apply it now. */
    looks: (): Record<string, Record<string, unknown>> =>
      Object.fromEntries(
        renderer!.root
          .findAll((node) => node.type === ("slot" as never))
          .map((slot) => {
            const view =
              slot.findAll((node) => node.type === ("native-surface" as never))[0] ??
              slot.findAll((node) => node.type === ("view" as never))[0]!;
            const name = slot.findAll((node) => node.type === ("screen" as never))[0]!.props.name;
            const style = Object.assign({}, ...[view.props.style].flat(Infinity).filter(Boolean));
            return [name, style];
          }),
      ),
    close: () => act(() => renderer!.unmount()),
  };
};

const rendersDuring = async (step: () => Promise<void>): Promise<string[]> => {
  harness.screens.length = 0;
  await step();
  return [...harness.screens];
};

test("a switch between kept tabs renders neither the tab left nor the tab shown", async () => {
  const tabs = await mount();
  try {
    // Every kept tab is built once, hidden or shown.
    await tabs.show("library");
    assert.deepEqual(await rendersDuring(() => tabs.show("index")), []);
    assert.deepEqual(await rendersDuring(() => tabs.show("library")), []);
    assert.deepEqual(await rendersDuring(() => tabs.show("albums")), []);
    assert.deepEqual(await rendersDuring(() => tabs.show("index")), []);
  } finally {
    await tabs.close();
  }
});

test("returning to Home with shallow-equal params ({} vs undefined or equal values) renders nothing (#2174)", async () => {
  const tabs = await mount();
  try {
    harness.causes.length = 0;
    await tabs.show("library");
    // expo-router's return to Home hands the route a fresh `{}` params object and a path.
    assert.deepEqual(
      await rendersDuring(async () => {
        await tabs.change("index", { params: {}, path: "/" });
        await tabs.show("index");
      }),
      [],
    );
    assert.deepEqual(harness.causes, []);
    // Another fresh `{}` or `{ filter: undefined }` still matches empty params.
    assert.deepEqual(
      await rendersDuring(() => tabs.change("index", { params: { filter: undefined } })),
      [],
    );
    // An actual param change still renders once with `changed route.params`.
    assert.deepEqual(
      await rendersDuring(() => tabs.change("albums", { params: { sort: "year" } })),
      ["albums"],
    );
    assert.deepEqual(harness.causes, ["tab:albums changed route.params"]);
    // A new object with the same primitive key-value pairs renders nothing.
    assert.deepEqual(
      await rendersDuring(() => tabs.change("albums", { params: { sort: "year" } })),
      [],
    );
    assert.deepEqual(
      await rendersDuring(() =>
        tabs.change("albums", { params: { sort: "year", extra: undefined } }),
      ),
      [],
    );
    // Changing a value or clearing params renders again.
    assert.deepEqual(
      await rendersDuring(() => tabs.change("albums", { params: { sort: "title" } })),
      ["albums"],
    );
    assert.deepEqual(await rendersDuring(() => tabs.change("albums", { params: {} })), ["albums"]);
    assert.deepEqual(await rendersDuring(() => tabs.change("albums", { params: undefined })), []);
  } finally {
    await tabs.close();
  }
});

test("a tab whose nested route changed renders, and only that tab", async () => {
  const tabs = await mount();
  try {
    await tabs.show("library");
    const pushed: NestedState = { index: 1, routes: [{ name: "index" }, { name: "album/[id]" }] };
    assert.deepEqual(await rendersDuring(() => tabs.change("library", { state: pushed })), [
      "library",
    ]);
    // Shown again with its pushed screen: nothing renders for the switch.
    await tabs.show("index");
    assert.deepEqual(await rendersDuring(() => tabs.show("library")), []);
  } finally {
    await tabs.close();
  }
});

test("a tab whose params or options changed while hidden renders once, not again when it shows", async () => {
  const tabs = await mount();
  try {
    harness.causes.length = 0;
    // Hidden, not frozen by default (#1535): it renders once as they change, and showing it
    // renders nothing. A comparison bundle's frozen tab renders once when it shows instead.
    assert.deepEqual(
      await rendersDuring(() => tabs.change("albums", { params: { sort: "year" } })),
      ["albums"],
    );
    assert.deepEqual(harness.causes, ["tab:albums changed route.params"]);
    assert.deepEqual(await rendersDuring(() => tabs.show("albums")), []);
    assert.deepEqual(await rendersDuring(() => tabs.setOptions("library", { title: "Library" })), [
      "library",
    ]);
    assert.deepEqual(harness.causes, [
      "tab:albums changed route.params",
      "tab:library changed options.title",
    ]);
    assert.deepEqual(await rendersDuring(() => tabs.show("library")), []);
    // The same options again, in a new object as each navigation makes them: no render.
    assert.deepEqual(
      await rendersDuring(() => tabs.setOptions("library", { title: "Library" })),
      [],
    );
    assert.deepEqual(await rendersDuring(() => tabs.show("index")), []);
  } finally {
    await tabs.close();
  }
});

test("a re-tap that pops a tab back to its root renders that tab, and only it", async () => {
  const tabs = await mount();
  try {
    await tabs.show("library");
    const pushed: NestedState = { index: 1, routes: [{ name: "index" }, { name: "album/[id]" }] };
    await tabs.change("library", { state: pushed });
    // The trigger's press (`tabPress`) pops the tab's stack to its root while it shows.
    const root: NestedState = { index: 0, routes: [{ name: "index" }] };
    assert.deepEqual(await rendersDuring(() => tabs.change("library", { state: root })), [
      "library",
    ]);
  } finally {
    await tabs.close();
  }
});

test("on a weak phone a switch between kept tabs renders neither the tab left nor the tab shown", async () => {
  assert.equal(WEAK.freeze, true);
  const tabs = await mount(WEAK);
  try {
    await tabs.show("library");
    assert.deepEqual(await rendersDuring(() => tabs.show("index")), []);
    assert.deepEqual(await rendersDuring(() => tabs.show("library")), []);
    assert.deepEqual(await rendersDuring(() => tabs.show("albums")), []);
    assert.deepEqual(await rendersDuring(() => tabs.show("index")), []);
  } finally {
    await tabs.close();
  }
});

test("on a weak phone a hidden tab is frozen, and the tab on screen isn't", async () => {
  const tabs = await mount(WEAK);
  try {
    await tabs.show("library");
    assert.deepEqual(harness.frozenNow(), ["index", "albums"]);
    await tabs.show("index");
    assert.deepEqual(harness.frozenNow(), ["library", "albums"]);
  } finally {
    await tabs.close();
  }
  const strong = await mount();
  try {
    await strong.show("library");
    assert.deepEqual(harness.frozenNow(), []);
  } finally {
    await strong.close();
  }
});

test("on a weak phone a tab comes back on its pushed screen, rendering nothing for the switch", async () => {
  const tabs = await mount(WEAK);
  try {
    await tabs.show("library");
    const pushed: NestedState = { index: 1, routes: [{ name: "index" }, { name: "album/[id]" }] };
    assert.deepEqual(await rendersDuring(() => tabs.change("library", { state: pushed })), [
      "library",
    ]);
    await tabs.show("index");
    await tabs.show("albums");
    assert.deepEqual(await rendersDuring(() => tabs.show("library")), []);
    assert.equal(tabs.depth("library"), 2);
  } finally {
    await tabs.close();
  }
});

test("on a weak phone a tab whose params changed while hidden renders once, as it shows", async () => {
  const tabs = await mount(WEAK);
  try {
    harness.causes.length = 0;
    // Frozen: nothing renders while it's hidden, and the change renders once when it shows.
    assert.deepEqual(
      await rendersDuring(() => tabs.change("albums", { params: { sort: "year" } })),
      [],
    );
    assert.deepEqual(await rendersDuring(() => tabs.setOptions("albums", { title: "Albums" })), []);
    assert.deepEqual(await rendersDuring(() => tabs.show("albums")), ["albums"]);
    assert.deepEqual(harness.causes, ["tab:albums changed route.params, options.title"]);
    assert.deepEqual(await rendersDuring(() => tabs.show("index")), []);
  } finally {
    await tabs.close();
  }
});

test("on a weak phone a re-tap that pops a tab back to its root renders that tab, and only it", async () => {
  const tabs = await mount(WEAK);
  try {
    await tabs.show("library");
    const pushed: NestedState = { index: 1, routes: [{ name: "index" }, { name: "album/[id]" }] };
    await tabs.change("library", { state: pushed });
    const root: NestedState = { index: 0, routes: [{ name: "index" }] };
    assert.deepEqual(await rendersDuring(() => tabs.change("library", { state: root })), [
      "library",
    ]);
    assert.equal(tabs.depth("library"), 1);
  } finally {
    await tabs.close();
  }
});

test("an overlaid hidden tab stays in the window, laid out, unseen and out of touches (#1566)", () => {
  const renderFn = renderTabScreens(["index", "library"], parseTabScreens("overlay"));
  const descriptor = (name: string) =>
    ({
      route: { key: `${name}-key`, name },
      options: {},
      navigation: {},
      render: () => createElement("screen", { name }),
    }) as unknown as Parameters<typeof renderFn>[0];
  const slot = (isFocused: boolean) =>
    ({ isFocused, loaded: true, index: 0, detachInactiveScreens: false }) as Parameters<
      typeof renderFn
    >[1];
  const flat = (style: unknown): Record<string, unknown> =>
    Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
  // The tab's `Screen`, under the `TabShown` that stamps its commit (#1569).
  type Element = { props: Record<string, unknown> & { children?: unknown } };
  const screenOf = (rendered: unknown): Element => (rendered as Element).props.children as Element;
  const hidden = screenOf(renderFn(descriptor("library"), slot(false)));
  const shown = screenOf(renderFn(descriptor("index"), slot(true)));
  assert.equal(hidden.props.enabled, false);
  assert.equal(hidden.props.activityState, 2);
  assert.equal(hidden.props.pointerEvents, "none");
  assert.equal(hidden.props.importantForAccessibility, "no-hide-descendants");
  assert.equal(flat(hidden.props.style).opacity, 0);
  assert.equal(flat(hidden.props.style).position, "absolute");
  assert.equal(shown.props.pointerEvents, "auto");
  assert.equal(flat(shown.props.style).opacity, undefined);
  // The default keeps a hidden tab out of the window, as before.
  const detached = screenOf(
    renderTabScreens(["index", "library"], WEAK)(descriptor("library"), slot(false)),
  );
  assert.equal(detached.props.activityState, 0);
  assert.equal(flat(detached.props.style).opacity, undefined);
});

/** A weak phone keeping Home alone in the window while another tab shows (#1572). */
const HOME_OVERLAY = parseTabScreens("home-overlay", "simple");

test("under home-overlay Home stays in the window, laid out, unseen and out of touches; the others freeze as before (#1572)", () => {
  const renderFn = renderTabScreens(["index", "library"], HOME_OVERLAY);
  const descriptor = (name: string) =>
    ({
      route: { key: `${name}-key`, name },
      options: {},
      navigation: {},
      render: () => createElement("screen", { name }),
    }) as unknown as Parameters<typeof renderFn>[0];
  const slot = (isFocused: boolean) =>
    ({ isFocused, loaded: true, index: 0, detachInactiveScreens: true }) as Parameters<
      typeof renderFn
    >[1];
  const flat = (style: unknown): Record<string, unknown> =>
    Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
  type Element = { type?: unknown; props: Record<string, unknown> & { children?: unknown } };
  const screenOf = (rendered: unknown): Element => (rendered as Element).props.children as Element;
  // Home's hiding sits on a view inside its native screen, which can't take touches' choice.
  const coverOf = (screen: Element): Element => screen.props.children as Element;

  const hiddenHome = screenOf(renderFn(descriptor("index"), slot(false)));
  const shownHome = screenOf(renderFn(descriptor("index"), slot(true)));
  // A native screen in the native container, attached below the tab on top.
  assert.equal(hiddenHome.props.enabled, true);
  assert.equal(hiddenHome.props.activityState, 1);
  assert.equal(hiddenHome.props.freezeOnBlur, false);
  assert.equal(flat(hiddenHome.props.style).position, "absolute");
  assert.equal(flat(hiddenHome.props.style).display, undefined);
  assert.equal(coverOf(hiddenHome).props.pointerEvents, "none");
  assert.equal(coverOf(hiddenHome).props.importantForAccessibility, "no-hide-descendants");
  assert.equal(coverOf(hiddenHome).props.accessibilityElementsHidden, true);
  assert.equal(flat(coverOf(hiddenHome).props.style).opacity, 0);
  assert.equal(shownHome.props.activityState, 2);
  assert.equal(coverOf(shownHome).props.pointerEvents, "auto");
  assert.equal(flat(coverOf(shownHome).props.style).opacity, undefined);
  // The same tree either way, so showing Home again mounts nothing.
  assert.equal(coverOf(shownHome).type, coverOf(hiddenHome).type);

  const hiddenLibrary = screenOf(renderFn(descriptor("library"), slot(false)));
  const weakLibrary = screenOf(
    renderTabScreens(["index", "library"], WEAK)(descriptor("library"), slot(false)),
  );
  assert.equal(hiddenLibrary.props.enabled, true);
  assert.equal(hiddenLibrary.props.activityState, 0);
  assert.equal(hiddenLibrary.props.freezeOnBlur, true);
  assert.deepEqual(flat(hiddenLibrary.props.style), flat(weakLibrary.props.style));
});

test("under home-overlay Home isn't frozen while hidden, the other tabs are, and switches render nothing (#1572)", async () => {
  const tabs = await mount(HOME_OVERLAY);
  try {
    await tabs.show("library");
    assert.deepEqual(harness.frozenNow(), ["albums"]);
    assert.deepEqual(await rendersDuring(() => tabs.show("index")), []);
    assert.deepEqual(harness.frozenNow(), ["library", "albums"]);
    assert.deepEqual(await rendersDuring(() => tabs.show("library")), []);
    assert.deepEqual(await rendersDuring(() => tabs.show("albums")), []);
    assert.deepEqual(await rendersDuring(() => tabs.show("index")), []);
  } finally {
    await tabs.close();
  }
});

test("under home-overlay nested routes and a re-tap's pop work as before (#1572)", async () => {
  const tabs = await mount(HOME_OVERLAY);
  try {
    await tabs.show("library");
    const pushed: NestedState = { index: 1, routes: [{ name: "index" }, { name: "album/[id]" }] };
    assert.deepEqual(await rendersDuring(() => tabs.change("library", { state: pushed })), [
      "library",
    ]);
    await tabs.show("index");
    await tabs.show("albums");
    assert.deepEqual(await rendersDuring(() => tabs.show("library")), []);
    assert.equal(tabs.depth("library"), 2);
    const root: NestedState = { index: 0, routes: [{ name: "index" }] };
    assert.deepEqual(await rendersDuring(() => tabs.change("library", { state: root })), [
      "library",
    ]);
    assert.equal(tabs.depth("library"), 1);
  } finally {
    await tabs.close();
  }
});

/** Every tab overlaid, the UI thread switching Home and Library (#1601). */
const UI_SWITCH = parseTabScreens("ui-switch", "simple");

test("under ui-switch an attached tab shows as the UI thread says, before any commit; one not attached stays out of sight (#1601)", async () => {
  ui.attachedOnUi.set(["index", "library"]);
  ui.committedTab.set("index");
  ui.seenTab.set("index");
  ui.uiSwitching.set(true);
  const tabs = await mount(UI_SWITCH, ["index", "library"]);
  try {
    let looks = tabs.looks();
    assert.equal(looks.index!.position, "absolute");
    assert.equal(looks.library!.position, "absolute");
    assert.equal(looks.albums!.display, "none");
    // The bar's worklet: Library shows at once, while JS's commit still shows Home.
    assert.equal(ui.seeTabOnUi("library"), true);
    assert.equal(ui.shownOnUi("library", ui.tabSelection), true);
    assert.equal(ui.shownOnUi("index", ui.tabSelection), false);
    assert.deepEqual(await rendersDuring(() => tabs.show("library")), []);
    ui.committedTab.set("library");
    // A tab not attached isn't switched by the UI thread: what JS commits shows.
    assert.equal(ui.seeTabOnUi("albums"), false);
    assert.equal(ui.shownOnUi("library", ui.tabSelection), true);
    await tabs.show("albums");
    ui.committedTab.set("albums");
    looks = tabs.looks();
    assert.equal(looks.albums!.display, undefined);
    // Back to an attached tab from the bar: the tab JS shows steps aside before its commit.
    ui.seeTabOnUi("index");
    assert.equal(ui.shownOnUi("index", ui.tabSelection), true);
    assert.equal(ui.shownOnUi("albums", ui.tabSelection), false);
  } finally {
    await tabs.close();
  }
});

test("under ui-switch with a screen reader on, attached tabs show as JS commits them (#1601)", async () => {
  ui.attachedOnUi.set(["index", "library"]);
  ui.committedTab.set("index");
  ui.uiSwitching.set(false);
  const tabs = await mount(UI_SWITCH, ["index", "library"]);
  try {
    ui.seenTab.set("library");
    assert.equal(ui.shownOnUi("index", ui.tabSelection), true);
    assert.equal(ui.shownOnUi("library", ui.tabSelection), false);
  } finally {
    await tabs.close();
    ui.uiSwitching.set(true);
  }
});

test("under ui-switch nested routes and a re-tap's pop work as before (#1601)", async () => {
  ui.attachedOnUi.set(["index", "library"]);
  const tabs = await mount(UI_SWITCH, ["index", "library"]);
  try {
    await tabs.show("library");
    const pushed: NestedState = { index: 1, routes: [{ name: "index" }, { name: "album/[id]" }] };
    assert.deepEqual(await rendersDuring(() => tabs.change("library", { state: pushed })), [
      "library",
    ]);
    await tabs.show("index");
    await tabs.show("albums");
    assert.deepEqual(await rendersDuring(() => tabs.show("library")), []);
    assert.equal(tabs.depth("library"), 2);
    const root: NestedState = { index: 0, routes: [{ name: "index" }] };
    assert.deepEqual(await rendersDuring(() => tabs.change("library", { state: root })), [
      "library",
    ]);
    assert.equal(tabs.depth("library"), 1);
  } finally {
    await tabs.close();
  }
});

test("each kept tab's screen reads its own route's key, shown or hidden (#1658)", async () => {
  for (const screens of [undefined, WEAK, UI_SWITCH]) {
    harness.keys.length = 0;
    const tabs = await mount(screens, ["index", "library"]);
    try {
      assert.deepEqual(Object.fromEntries(harness.keys), {
        index: "index-key",
        library: "library-key",
        albums: "albums-key",
      });
    } finally {
      await tabs.close();
    }
  }
});

function LibraryProbe() {
  return createElement("library-viewport", { screenKey: useScreenKey() });
}

test("the Library surface replaces its route, stays warm and remounts only after eviction", async () => {
  const routes = [route("index"), route("library", { path: "/library" })];
  const visit = (index: number, kept: readonly string[]) =>
    createElement(TabsNavigator, {
      state: { index, routes },
      options: {},
      renderFn: renderTabScreens(kept, UI_SWITCH, kept, LibraryProbe),
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(visit(0, ["index"]));
  });
  const surfaces = () => tree.root.findAllByType("library-viewport" as never);
  try {
    assert.equal(surfaces().length, 0);
    harness.screens.length = 0;
    const pair = ["index", "library"];
    await act(() => tree.update(visit(1, pair)));
    assert.equal(surfaces().length, 1);
    const first = surfaces()[0]!;
    assert.equal(first.props.screenKey, "library-key");
    await act(() => tree.update(visit(0, pair)));
    assert.equal(surfaces()[0], first);
    await act(() => tree.update(visit(1, pair)));
    assert.equal(surfaces()[0], first);
    await act(() => tree.update(visit(0, ["index"])));
    assert.equal(surfaces().length, 0);
    await act(() => tree.update(visit(1, pair)));
    assert.equal(surfaces().length, 1);
    assert.notEqual(surfaces()[0], first);
    assert.ok(!harness.screens.includes("library"));
  } finally {
    await act(() => tree.unmount());
  }
});

test("a tab nothing changed in is handed back as it was drawn (#3358)", () => {
  const renderFn = renderTabScreens(KEPT);
  const navigation = {};
  const draw = (from: TabRoute, isFocused: boolean, options: object = {}) =>
    renderFn(
      { route: from, options, navigation, render: () => null } as unknown as Parameters<
        typeof renderFn
      >[0],
      { isFocused, loaded: true, index: 0, detachInactiveScreens: true } as Parameters<
        typeof renderFn
      >[1],
    );
  const library = route("library");
  const albums = route("albums");
  const first = draw(library, false);
  const other = draw(albums, true);
  assert.equal(draw(library, false), first);
  assert.equal(draw(albums, true), other);
  const shown = draw(library, true);
  assert.notEqual(shown, first);
  const pushed = { ...library, [CHILD_STATE]: { index: 0, routes: [{ name: "album" }] } };
  const deeper = draw(pushed, true);
  assert.notEqual(deeper, shown);
  assert.equal(draw(pushed, true), deeper);
  assert.notEqual(draw(pushed, true, { lazy: false }), deeper);
});
