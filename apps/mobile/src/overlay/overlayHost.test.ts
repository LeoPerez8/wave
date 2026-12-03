import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Profiler, createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
  resetSharedValueWrites,
  resetTimedAnimations,
  sharedValueWrites,
  timedAnimations,
} from "../perf/renderHarness.ts";

// What a long-press menu costs before its first frame (#1560): the veil it
// opens over, and the renders the host spends placing the card.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Probe {
  shown: number;
  /** What cards asked of the keyboard: "metrics", "listen", "visible", "dismiss". */
  keyboard: string[];
  /** Whether the keyboard is up as a card opens. */
  keyboardUp: boolean;
  /** Whether a screen reader runs. */
  reader: boolean;
  /** Accessibility focus events sent to cards. */
  focused: number;
  /** The names cards render under (`useRenderCost`), in order. */
  costs: string[];
  /** Glass surfaces mounted since the test began. */
  glass: number;
  /** The backdrop the last glass rendered records; null records none. */
  backdrop: string | null | undefined;
  /** The floating chrome's height, which changes as the route does. */
  chrome: { value: number; listeners: Set<() => void> };
}
const probe = (): Probe =>
  (globalThis as unknown as { __overlayHostTest: Probe }).__overlayHostTest;
Object.assign(globalThis, {
  __overlayHostTest: {
    shown: 0,
    costs: [],
    keyboard: [],
    keyboardUp: false,
    reader: false,
    focused: 0,
    glass: 0,
    backdrop: undefined,
    chrome: { value: 0, listeners: new Set() },
  } satisfies Probe,
});

const WINDOW = { width: 412, height: 915, fontScale: 1 };
const SCRIM = "#000000";

const stubs = nativeStubs();
const [
  { OverlayHost },
  overlay,
  { runPressedAt },
  { useSlideToChoose, useLightSlideToChoose, SlideHighlight },
  heldTouch,
  menuVeil,
] = await loadWithStubs<
  [
    typeof import("./OverlayHost.tsx"),
    typeof import("./overlay.ts"),
    typeof import("../motion/pressedRect.ts"),
    typeof import("./useSlideToChoose.ts"),
    typeof import("../motion/heldTouch.ts"),
    typeof import("./menuVeil.ts"),
  ]
>(
  [
    import.meta.resolve("./OverlayHost.tsx"),
    import.meta.resolve("./overlay.ts"),
    import.meta.resolve("../motion/pressedRect.ts"),
    import.meta.resolve("./useSlideToChoose.ts"),
    import.meta.resolve("../motion/heldTouch.ts"),
    import.meta.resolve("./menuVeil.ts"),
  ],
  {
    ...stubs,
    "react-native": stubModule(`
      export const View = "view", Pressable = "pressable", Text = "text";
      export const StyleSheet = { hairlineWidth: 1, absoluteFill: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }, create: styles => styles };
      const probe = () => globalThis.__overlayHostTest;
      export const AccessibilityInfo = { sendAccessibilityEvent() { probe().focused++; } };
      export const BackHandler = { addEventListener: () => ({ remove() {} }) };
      export const Keyboard = {
        dismiss() { probe().keyboard.push("dismiss"); },
        isVisible() { probe().keyboard.push("visible"); return probe().keyboardUp; },
        metrics() { probe().keyboard.push("metrics"); return undefined; },
        addListener() { probe().keyboard.push("listen"); return { remove() {} }; },
      };
      export const useWindowDimensions = () => (${JSON.stringify(WINDOW)});
    `),
    "react-native-reanimated": countingReanimated,
    "react-native-worklets": stubModule(`
      export const scheduleOnRN = (run, ...args) => run(...args);
      export const scheduleOnUI = (run, ...args) => run(...args);
    `),
    "react-native-safe-area-context": stubModule(
      `export const useSafeAreaInsets = () => ({ top: 24, bottom: 24, left: 0, right: 0 });`,
    ),
    "react-native-svg": stubModule(`
      export default "svg";
      export const Path = "path";
    `),
    "@/localisation/localisation": stubModule(
      `export const useLocalisation = () => ({ strings: { settings: { close: "Close" } } });`,
    ),
    "@/glass/Glass": stubModule(`
      import { useEffect } from ${JSON.stringify(import.meta.resolve("react"))};
      export const Glass = ({ backdropId }) => {
        globalThis.__overlayHostTest.backdrop = backdropId;
        useEffect(() => void globalThis.__overlayHostTest.glass++, []);
        return null;
      };
    `),
    "@/lib/screenReader": stubModule(
      `export const useScreenReader = () => globalThis.__overlayHostTest.reader;`,
    ),
    "@/lib/renderCost": stubModule(`
      export const useRenderCost = (name) => { globalThis.__overlayHostTest.costs.push(name); };
      export const PerfProfiler = ({ children }) => children;
    `),
    "@/lib/timing": stubModule(`
      export const timingBackPressed = () => {};
      export const timingMenuEntered = () => {};
      export const timingMenuShown = () => { globalThis.__overlayHostTest.shown++; };
    `),
    "@/theme/useThemeColor": stubModule(
      `export const useThemeColor = () => ${JSON.stringify(SCRIM)};`,
    ),
    "@/chrome/chrome": stubModule(`
      import { useSyncExternalStore } from ${JSON.stringify(import.meta.resolve("react"))};
      const chrome = () => globalThis.__overlayHostTest.chrome;
      export const BACKDROP = { root: "backdrop" };
      export const floatingChromeHeight = {
        get: () => chrome().value,
        subscribe: (listener) => {
          chrome().listeners.add(listener);
          return () => chrome().listeners.delete(listener);
        },
      };
      // Follows the route, as the real hook does through usePathname.
      export const useFloatingChromeHeight = () =>
        useSyncExternalStore(floatingChromeHeight.subscribe, floatingChromeHeight.get);
      export const FloatingChromeHeight = () => null;
    `),
    "./ToastHost": stubModule(`export const ToastHost = () => null;`),
  },
);

/** How tall the veil lays out: the window, or taller when drawing edge to edge. */
let veilHeight = WINDOW.height;

/** A menu entry's place in the window: below the row, under a finger sliding down to it. */
const ENTRY = { x: 0, y: 300, width: 412, height: 56 };

/** Fabric answers a laid-out view's size: the veil's, and a card 300 dp tall; and an entry's place. */
let measures = 0;
const createNodeMock = (element: { props: unknown }) => ({
  offsetWidth: WINDOW.width,
  offsetHeight:
    (element.props as { accessibilityLabel?: string }).accessibilityLabel === undefined
      ? veilHeight
      : 300,
  measureInWindow: (done: (x: number, y: number, width: number, height: number) => void) => {
    measures++;
    done(ENTRY.x, ENTRY.y, ENTRY.width, ENTRY.height);
  },
});

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => {
    overlay.dismissAllOverlays();
    // The cards' exits run at once under the test's Reanimated, removing them.
  });
  await act(() => renderer?.unmount());
  renderer = undefined;
  veilHeight = WINDOW.height;
  Object.assign(probe(), { keyboard: [], keyboardUp: false, reader: false, focused: 0 });
});

/** React commits of the host and its cards since it mounted. */
let commits = 0;

const mount = async () => {
  commits = 0;
  await act(() => {
    renderer = create(
      createElement(
        Profiler,
        { id: "host", onRender: () => void commits++ },
        createElement(OverlayHost, null, createElement("view")),
      ),
      { createNodeMock },
    );
  });
  return renderer as ReactTestRenderer;
};

const ROW = { left: 0, top: 200, right: 412, bottom: 256 };

const openFromRow = async (render: () => unknown = () => createElement("text", null, "Entry")) =>
  act(() => {
    runPressedAt(
      ROW,
      () => overlay.openOverlay({ label: "Song", anchor: ROW, render: render as never }),
      { key: 7 },
    );
  });

/** The one veil the host keeps for long-press menus (#1648), told apart from cards' own. */
const MENU_VEIL = "menuVeil";

const flatStyle = (node: ReactTestInstance): Record<string, unknown> =>
  Object.assign({}, ...[node.props.style as unknown].flat(Infinity).filter(Boolean));

test("a menu opened from a row dims the window around the row with views, drawing no SVG", async () => {
  const host = await mount();
  await openFromRow();
  assert.equal(host.root.findAll((node) => (node.type as unknown) === "svg").length, 0);
  // The row's hole: ceil(hypot(412, 915)) = 1004 dp of border around the row, corners of 8.
  const ring = host.root.findAll((node) => flatStyle(node).borderWidth === 1004);
  assert.equal(ring.length, 1);
  assert.deepEqual(
    { ...flatStyle(ring[0] as ReactTestInstance) },
    {
      position: "absolute",
      left: -1004,
      top: -804,
      width: 2420,
      height: 2064,
      borderWidth: 1004,
      borderRadius: 1012,
      borderColor: "#00000040",
    },
  );
});

test("a card opened without a press dims the whole window", async () => {
  const host = await mount();
  await act(() => {
    overlay.openOverlay({ label: "Sleep timer", render: () => createElement("text", null, "x") });
  });
  assert.equal(host.root.findAll((node) => (node.type as unknown) === "svg").length, 0);
  const veil = host.root.findAll(
    (node) => (node.type as unknown) === "view" && flatStyle(node).backgroundColor === "#00000040",
  );
  assert.equal(veil.length, 1);
  assert.equal(flatStyle(veil[0] as ReactTestInstance).borderWidth, undefined);
});

test("a menu is placed by one render after its hidden layout, before its first frame", async () => {
  await mount();
  const before = commits;
  const shown = probe().shown;
  await openFromRow();
  assert.equal(probe().shown, shown + 1);
  // The hidden, unbounded layout, then the card placed where it settles: nothing in between.
  assert.equal(commits - before, 2);
});

test("a veil taller than the window that shows the row drops the heading before the card is placed", async () => {
  veilHeight = 960;
  const host = await mount();
  const before = commits;
  const shown = probe().shown;
  // Below the window's bottom, but inside the edge-to-edge veil: it is highlighted after all.
  const low = { left: 0, top: 920, right: 412, bottom: 950 };
  await act(() => {
    runPressedAt(
      low,
      () =>
        overlay.openOverlay({
          label: "Song",
          anchor: low,
          render: () => createElement("text", null, "Entry"),
        }),
      { key: 8 },
    );
  });
  assert.equal(probe().shown, shown + 1);
  // The kept shell knows its veil's height already (#1648): the first layout drops the heading,
  // and one render places the card.
  assert.equal(commits - before, 2);
  assert.equal(
    host.root.findAll((node) => ((flatStyle(node).borderWidth as number | undefined) ?? 0) > 0)
      .length,
    1,
  );
});

// A menu prepared during a long press's hold (#1611).

/** The UI thread's frames: a worklet's `requestAnimationFrame` waits here for `frameAt`. */
let frames: ((at: number) => void)[] = [];
Object.assign(globalThis, {
  requestAnimationFrame: (run: (at: number) => void) => {
    frames.push(run);
    return frames.length;
  },
});
const frameAt = (at: number) => {
  const due = frames;
  frames = [];
  for (const run of due) run(at);
};

/** A hold on the row known as 7, from 1 000 ms with a 110 ms delay, still before it. */
const holding = () => {
  const state = { hidden: true, shown: [] as [number, boolean][] };
  const hold = {
    touchAt: 1000,
    delayMs: 110,
    hidden: () => state.hidden,
    shown: (at: number, card: boolean) => void state.shown.push([at, card]),
  };
  return { state, hold };
};

let contentRenders = 0;
const Content = () => {
  contentRenders++;
  return createElement("text", null, "Entry");
};

const prepareFromRow = async (hold: ReturnType<typeof holding>["hold"]) =>
  act(() => {
    runPressedAt(
      ROW,
      () =>
        overlay.openOverlay({ label: "Song", anchor: ROW, render: () => createElement(Content) }),
      { key: 7, hold },
    );
  });

const layerOf = (host: ReactTestRenderer) =>
  host.root.find(
    (node) =>
      (node.type as unknown) === "view" &&
      node.props.pointerEvents !== undefined &&
      node.props.nativeID !== MENU_VEIL,
  );
const cardsIn = (host: ReactTestRenderer) =>
  host.root.findAll(
    (node) => (node.type as unknown) === "view" && node.props.accessibilityLabel === "Song",
  ).length;
const veilOpacity = (host: ReactTestRenderer) =>
  flatStyle(
    host.root.find(
      (node) =>
        (node.type as unknown) === "view" &&
        node.props.onLayout !== undefined &&
        node.props.accessibilityLabel === undefined &&
        node.props.nativeID !== MENU_VEIL,
    ),
  ).opacity;

test("a menu prepared during the hold lays out unseen and untouchable, and nothing else sees it", async () => {
  frames = [];
  const host = await mount();
  const shown = probe().shown;
  const { hold } = holding();
  await prepareFromRow(hold);
  assert.equal(layerOf(host).props.pointerEvents, "none");
  assert.equal(layerOf(host).props.importantForAccessibility, "no-hide-descendants");
  assert.equal(veilOpacity(host), 0);
  assert.equal(probe().shown, shown);
  assert.equal(overlay.isOverlayOpen(), false);
  assert.equal(overlay.dismissTopOverlay(), false);
});

test("at the delay the UI thread shows the veil and the laid-out card, then tells JS", async () => {
  frames = [];
  const host = await mount();
  const { state, hold } = holding();
  await prepareFromRow(hold);
  frameAt(1050);
  assert.equal(veilOpacity(host), 0);
  assert.deepEqual(state.shown, []);
  frameAt(1116);
  assert.equal(veilOpacity(host), 1);
  assert.deepEqual(state.shown, [[1116, true]]);
  // Its frames stop once it has shown the card.
  assert.equal(frames.length, 0);
});

test("opening a prepared menu takes it as it is: one commit, its content not rendered again", async () => {
  frames = [];
  const host = await mount();
  const { state, hold } = holding();
  await prepareFromRow(hold);
  const renders = contentRenders;
  const shown = probe().shown;
  state.hidden = false;
  await act(() => void overlay.revealPreparedFrom(7));
  assert.equal(contentRenders, renders);
  assert.equal(layerOf(host).props.pointerEvents, "box-none");
  assert.equal(probe().shown, shown + 1);
  assert.equal(overlay.isOverlayOpen(), true);
  // Another row's long press opens nothing of it.
  assert.equal(overlay.revealPreparedFrom(8), false);
});

test("a hold called off drops its prepared card at once, and its frames stop", async () => {
  frames = [];
  const host = await mount();
  const { state, hold } = holding();
  await prepareFromRow(hold);
  await act(() => overlay.dropPreparedFrom(8));
  assert.equal(cardsIn(host), 1);
  await act(() => overlay.dropPreparedFrom(7));
  assert.equal(cardsIn(host), 0);
  frameAt(1200);
  assert.deepEqual(state.shown, []);
  assert.equal(overlay.revealPreparedFrom(7), false);
});

test("a prepared menu takes the held finger once it opens: sliding onto an entry and lifting chooses it", async () => {
  frames = [];
  await mount();
  const { state, hold } = holding();
  const chosen: number[] = [];
  const Entries = () => {
    const slide = useSlideToChoose((index) => void chosen.push(index));
    return createElement("view", { ref: slide.trackEntry(0) }, "Add to queue");
  };
  await act(() => {
    runPressedAt(
      ROW,
      () =>
        overlay.openOverlay({ label: "Song", anchor: ROW, render: () => createElement(Entries) }),
      { key: 7, hold },
    );
  });
  // The delay: the row holds the finger, then opens the card it prepared.
  state.hidden = false;
  await act(() => {
    heldTouch.holdTouch({ x: 200, y: 228 });
    overlay.revealPreparedFrom(7);
  });
  const settle = () => act(async () => void (await new Promise((done) => setImmediate(done))));
  await act(() => heldTouch.moveHeldTouch({ x: 200, y: 320 }));
  await settle();
  await act(() => heldTouch.releaseHeldTouch({ x: 200, y: 320 }));
  await settle();
  assert.deepEqual(chosen, [0]);
});

test("a menu's card renders under its own name in Wave's log (#1641)", async () => {
  await mount();
  probe().costs = [];
  await openFromRow();
  assert.ok(probe().costs.length > 0);
  assert.ok(probe().costs.every((name) => name === "OverlayCard"));
});

/** The veil's own view, which reports its laid-out size. */
const veilOf = (host: ReactTestRenderer) =>
  host.root
    .findAll(
      (node) =>
        (node.type as unknown) === "view" &&
        node.props.onLayout !== undefined &&
        node.props.accessibilityLabel === undefined &&
        node.props.nativeID !== MENU_VEIL,
    )
    .at(-1)!;
const layOut = (node: ReactTestInstance, width: number, height: number) =>
  act(() => node.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height } } }));

test("a veil laid out again at the size it has renders nothing (#1641)", async () => {
  const host = await mount();
  await openFromRow();
  const before = commits;
  await layOut(veilOf(host), WINDOW.width, WINDOW.height);
  assert.equal(commits, before);
  // A new size does re-render: the hole and the heading follow it.
  await layOut(veilOf(host), WINDOW.width, WINDOW.height + 40);
  assert.equal(commits, before + 1);
});

test("a menu's content is built once per open, not on every render of its card (#1641)", async () => {
  const host = await mount();
  let built = 0;
  const open = (keepsContent: boolean) =>
    act(() => {
      runPressedAt(
        ROW,
        () =>
          overlay.openOverlay({
            label: "Song",
            anchor: ROW,
            keepsContent,
            render: () => {
              built++;
              return createElement("text", null, "Entry");
            },
          }),
        { key: 7 },
      );
    });
  await open(true);
  assert.equal(built, 1);
  await layOut(veilOf(host), WINDOW.width, WINDOW.height + 40);
  assert.equal(built, 1);
  await act(() => overlay.dismissAllOverlays());
  // A card whose `render` may read other state builds it with each render.
  built = 0;
  await open(false);
  const opened = built;
  await layOut(veilOf(host), WINDOW.width, WINDOW.height + 80);
  assert.equal(built, opened + 1);
});

test("a menu's card fades in at its final size: no zoom under its glass (#1647)", async () => {
  const host = await mount();
  await openFromRow();
  const card = host.root.find(
    (node) => (node.type as unknown) === "view" && node.props.accessibilityLabel === "Song",
  );
  const style = flatStyle(card);
  assert.equal(style.opacity, 1);
  assert.equal(style.transform, undefined);
  assert.equal(style.transformOrigin, undefined);
});

test("sliding over a long-press menu's entries renders no row and measures them once (#1646)", async () => {
  const host = await mount();
  const chosen: number[] = [];
  let rowRenders = 0;
  const Row = ({ label }: { label: string }) => {
    rowRenders++;
    return createElement("text", null, label);
  };
  const Entries = () => {
    const slide = useLightSlideToChoose((index) => void chosen.push(index));
    return createElement(
      "view",
      { ref: slide.trackList },
      slide.highlight,
      createElement(
        "view",
        { ref: slide.trackEntry(0) },
        createElement(Row, { label: "Play Next" }),
      ),
    );
  };
  await act(() => heldTouch.holdTouch({ x: 200, y: 228 }));
  await openFromRow(() => createElement(Entries));
  const settle = () => act(async () => void (await new Promise((done) => setImmediate(done))));
  const rendered = rowRenders;
  resetTimedAnimations();
  await act(() => heldTouch.moveHeldTouch({ x: 200, y: 310 }));
  await settle();
  const measured = measures;
  resetSharedValueWrites();
  for (const y of [320, 330, 340, 300, 350]) {
    await act(() => heldTouch.moveHeldTouch({ x: 200, y }));
    await settle();
  }
  assert.equal(rowRenders, rendered);
  assert.equal(measures, measured);
  // Still on the same entry: the highlight isn't moved again, so the UI thread has nothing to draw.
  assert.equal(sharedValueWrites(), 0);
  // The one highlight sits on the entry, in the list's own coordinates.
  const highlight = host.root.findByType(SlideHighlight as never).findByType("view" as never);
  const style = flatStyle(highlight);
  // It moves by a transform, which the UI thread applies without laying the card out again.
  assert.deepEqual(
    [style.position, style.left, style.top, style.width, style.height, style.transform],
    ["absolute", 0, 0, 412, 56, [{ translateX: 0 }, { translateY: 0 }]],
  );
  assert.ok((style.opacity as number) > 0);
  // It shows at once on each entry the finger reaches: no fade a weak phone draws frame by frame.
  assert.equal(timedAnimations(), 0);
  await act(() => heldTouch.releaseHeldTouch({ x: 200, y: 320 }));
  await settle();
  assert.deepEqual(chosen, [0]);
  assert.equal(rowRenders, rendered);
  assert.equal(flatStyle(highlight).opacity, 0);
  // Leaving the list, it fades out once.
  assert.equal(timedAnimations(), 1);
});

// A menu skips the work only other cards need (#1642).

/** The view under the host that holds the app's screens. */
const rootOf = (host: ReactTestRenderer) =>
  host.root.find((node) => (node.type as unknown) === "view" && node.props.nativeID === "backdrop");

test("a menu opened with no keyboard up reads no keyboard height and dismisses nothing (#1642)", async () => {
  await mount();
  probe().keyboard = [];
  await openFromRow();
  assert.deepEqual(
    probe().keyboard.filter((call) => call !== "visible"),
    [],
  );
});

test("a menu opened while typing still dismisses the keyboard (#1642)", async () => {
  await mount();
  probe().keyboardUp = true;
  probe().keyboard = [];
  await openFromRow();
  assert.ok(probe().keyboard.includes("dismiss"));
  assert.ok(!probe().keyboard.includes("listen"));
});

test("a card someone types into still follows the keyboard's height (#1642)", async () => {
  await mount();
  probe().keyboardUp = true;
  probe().keyboard = [];
  await act(() => {
    overlay.openOverlay({
      label: "Rename",
      align: "top",
      render: () => createElement("text", null, "Field"),
    });
  });
  assert.ok(probe().keyboard.includes("listen"));
  assert.ok(!probe().keyboard.includes("dismiss"));
});

test("with no screen reader a menu sends no focus and leaves the screens' flag alone (#1642)", async () => {
  const host = await mount();
  await openFromRow();
  assert.equal(probe().focused, 0);
  assert.equal(rootOf(host).props.importantForAccessibility, "auto");
});

test("with a screen reader on a menu takes its focus and hides the screens behind it (#1642)", async () => {
  probe().reader = true;
  const host = await mount();
  await openFromRow();
  assert.equal(probe().focused, 1);
  assert.equal(rootOf(host).props.importantForAccessibility, "no-hide-descendants");
});

// One long-press menu host, mounted at start and reused; its veil armed from the press (#1648).

/** The host's own veil for long-press menus, and how much of it shows. */
const menuVeilOf = (host: ReactTestRenderer) =>
  host.root.find((node) => (node.type as unknown) === "view" && node.props.nativeID === MENU_VEIL);
const menuVeilOpacity = (host: ReactTestRenderer) => flatStyle(menuVeilOf(host)).opacity;
/** The rings that leave a row clear: the window's diagonal of border. */
const rings = (host: ReactTestRenderer) =>
  host.root.findAll(
    (node) => (node.type as unknown) === "view" && flatStyle(node).borderWidth === 1004,
  );

/**
 * Arms the host's veil from the row known as 7, pressed at 1 000 ms with a 110 ms delay. With
 * [rest], the finger then rests long enough for the veil to be laid out.
 */
const armFromRow = async ({ rest = true } = {}) => {
  const shown: number[] = [];
  menuVeil.armMenuVeil({
    key: 7,
    touchAt: 1000,
    delayMs: 110,
    rect: ROW,
    radius: undefined,
    onChrome: false,
    shown: (at) => void shown.push(at),
  });
  if (rest) await act(() => new Promise((done) => setTimeout(done, 80)));
  return shown;
};

test("one card shell and its glass are mounted at start, and every menu reuses them (#1648)", async () => {
  probe().glass = 0;
  const host = await mount();
  assert.equal(probe().glass, 1);
  // Hidden and untouchable until a menu opens in it, and its glass records no backdrop.
  assert.equal(layerOf(host).props.pointerEvents, "none");
  assert.equal(probe().backdrop, null);
  await openFromRow();
  assert.equal(probe().backdrop, "backdrop");
  await act(() => overlay.dismissAllOverlays());
  // Faded out and gone, the shell is idle again.
  await act(() => {
    for (const entry of overlay.hostCards().entries) overlay.removeOverlay(entry.id);
  });
  assert.equal(cardsIn(host), 0);
  assert.equal(probe().backdrop, null);
  await openFromRow(() => createElement("text", null, "Another"));
  assert.equal(probe().glass, 1);
  assert.equal(cardsIn(host), 1);
});

/** A navigation that moves the floating chrome (a tab switch, a push, the mini player). */
const moveChrome = async (value: number): Promise<void> => {
  const chrome = probe().chrome;
  chrome.value = value;
  await act(() => {
    for (const listener of chrome.listeners) listener();
  });
};

test("the kept shell renders nothing as navigation moves the floating chrome; a shown menu follows it (#1648)", async () => {
  await mount();
  probe().costs = [];
  await moveChrome(120);
  await moveChrome(0);
  assert.deepEqual(probe().costs, []);
  await openFromRow();
  probe().costs = [];
  await moveChrome(120);
  assert.ok(probe().costs.includes("OverlayCard"));
  await moveChrome(0);
});

test("the veil armed from a press shows at the delay on the UI thread, before any card (#1648)", async () => {
  frames = [];
  const host = await mount();
  assert.equal(menuVeilOpacity(host), 0);
  const shown = await armFromRow();
  frameAt(1050);
  assert.equal(menuVeilOpacity(host), 0);
  assert.deepEqual(shown, []);
  frameAt(1112);
  assert.equal(menuVeilOpacity(host), 1);
  assert.deepEqual(shown, [1112]);
  // It leaves the pressed row clear, as a card's own veil would.
  assert.equal(rings(host).length, 1);
  assert.equal(frames.length, 0);
  assert.equal(overlay.isOverlayOpen(), false);
});

test("a press called off before its delay shows no veil; after it, the veil goes (#1648)", async () => {
  frames = [];
  const host = await mount();
  const shown = await armFromRow({ rest: false });
  frameAt(1050);
  // A tap lays nothing out: the veil takes its shape once the finger rests.
  assert.equal(rings(host).length, 0);
  resetTimedAnimations();
  await act(() => menuVeil.disarmMenuVeil(7));
  frameAt(1200);
  assert.equal(menuVeilOpacity(host), 0);
  assert.deepEqual(shown, []);
  // Nor does it fade a veil that never showed.
  assert.equal(timedAnimations(), 0);
  // A hold whose menu opens nothing: the veil showed at the delay, and leaves.
  await armFromRow();
  frameAt(1120);
  assert.equal(menuVeilOpacity(host), 1);
  await act(() => menuVeil.disarmMenuVeil(8));
  assert.equal(menuVeilOpacity(host), 1);
  await act(() => menuVeil.disarmMenuVeil(7));
  assert.equal(menuVeilOpacity(host), 0);
});

test("the menu its press opens takes the veil over, draws none of its own, and takes it away (#1648)", async () => {
  frames = [];
  const host = await mount();
  await armFromRow();
  frameAt(1120);
  await openFromRow();
  assert.equal(rings(host).length, 1);
  // The row going (a list re-rendering under the menu) leaves the menu's veil up.
  await act(() => menuVeil.disarmMenuVeil(7));
  assert.equal(menuVeilOpacity(host), 1);
  await act(() => overlay.dismissAllOverlays());
  assert.equal(menuVeilOpacity(host), 0);
});

test("a menu prepared once its delay has passed renders its content in its first commit (#1648)", async () => {
  frames = [];
  await mount();
  const { hold } = holding();
  const late = { ...hold, touchAt: performance.now() - 1000 };
  let commitsAtContent = -1;
  const Late = () => {
    commitsAtContent = commits;
    return createElement("text", null, "Entry");
  };
  const before = commits;
  await act(() => {
    runPressedAt(
      ROW,
      () => overlay.openOverlay({ label: "Song", anchor: ROW, render: () => createElement(Late) }),
      { key: 7, hold: late },
    );
  });
  assert.equal(commitsAtContent, before);
});

test("a menu prepared before its delay still renders its content after its frame (#1611)", async () => {
  frames = [];
  await mount();
  const { hold } = holding();
  let commitsAtContent = -1;
  const Early = () => {
    commitsAtContent = commits;
    return createElement("text", null, "Entry");
  };
  const before = commits;
  await act(() => {
    runPressedAt(
      ROW,
      () =>
        overlay.openOverlay({
          label: "Song",
          anchor: ROW,
          render: () => createElement(Early),
        }),
      { key: 7, hold: { ...hold, touchAt: performance.now() + 10_000 } },
    );
  });
  assert.ok(commitsAtContent > before);
});

// A Home tile's or playlist row's menu opens from JS at the delay, as the veil shows. Anything the
// UI thread animates or commits then competes with the card's two commits (#1648): on the weak
// emulator the card came 150 ms later than with a card mounted fresh, which animates nothing then.
test("the veil shows at its delay at once: it runs no fade while JS opens the card (#1648)", async () => {
  frames = [];
  const host = await mount();
  await armFromRow();
  resetTimedAnimations();
  frameAt(1112);
  assert.equal(menuVeilOpacity(host), 1);
  assert.equal(timedAnimations(), 0);
  // The card's own entrance is the only motion its opening starts.
  await openFromRow();
  assert.equal(timedAnimations(), 1);
  assert.equal(menuVeilOpacity(host), 1);
});

test("a menu coming into the idle shell writes nothing to the UI thread but its entrance (#1648)", async () => {
  const host = await mount();
  // A card an earlier hold prepared and left.
  await act(() => overlay.dropPreparedFrom(7));
  // The shell has held a menu before, which closed and went.
  await openFromRow();
  await act(() => overlay.dismissAllOverlays());
  await act(() => {
    for (const entry of overlay.hostCards().entries) overlay.removeOverlay(entry.id);
  });
  assert.equal(cardsIn(host), 0);
  resetSharedValueWrites();
  await openFromRow();
  // Its entrance only: the shell went back to rest as the last menu left, and no hold counts it.
  assert.equal(sharedValueWrites(), 1);
  assert.equal(cardsIn(host), 1);
});

// At the delay the UI thread only shows the veil: a layout it commits there held the Home tile's
// menu back on the weak emulator, its frame taking ~100 ms of the UI thread, behind which the
// anchor's measurement and the card waited (#1648, round c).
test("a resting finger has its veil laid out by React before the delay, unseen (#1648)", async () => {
  frames = [];
  const host = await mount();
  const shown = await armFromRow();
  // Laid out around the row, still at no opacity, before any frame of the delay.
  assert.equal(rings(host).length, 1);
  assert.equal(menuVeilOpacity(host), 0);
  resetSharedValueWrites();
  frameAt(1112);
  assert.equal(menuVeilOpacity(host), 1);
  assert.deepEqual(shown, [1112]);
  // Showing it writes its opacity and stops the count; no shape goes in on the UI thread.
  assert.equal(sharedValueWrites(), 2);
});

test("a veil not yet laid out when its delay comes shows in the first frame after it is (#1648)", async () => {
  frames = [];
  const host = await mount();
  const shown = await armFromRow({ rest: false });
  frameAt(1112);
  assert.equal(menuVeilOpacity(host), 0);
  assert.deepEqual(shown, []);
  await act(() => new Promise((done) => setTimeout(done, 80)));
  frameAt(1130);
  assert.equal(menuVeilOpacity(host), 1);
  assert.deepEqual(shown, [1130]);
});
