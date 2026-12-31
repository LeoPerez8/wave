import { armMenuPreview } from "../motion/menuPreview.ts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Profiler, StrictMode, createElement, useContext } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

// What a long-press menu costs before its first frame (#1560): the veil it
// opens over, and the renders the host spends placing the card.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Probe {
  shown: number;
  /** Selection haptics given. */
  ticks: number;
  /** What cards asked of the keyboard: "metrics", "listen", "visible", "dismiss". */
  keyboard: string[];
  /** Whether the keyboard is up as a card opens. */
  keyboardUp: boolean;
  /** The field that has the focus. */
  input?: { readonly blur: () => void } | undefined;
  /** Whether a screen reader runs. */
  reader: boolean;
  /** Accessibility focus events sent to cards. */
  focused: number;
  /** The names cards render under (`useRenderCost`), in order. */
  costs: string[];
  /** The gestures attached to a mounted detector. */
  attached: Set<object>;
  /** The safe area frame's height, which the insets are measured in. */
  insetFrameHeight: number;
  /** Runs after the cards' layout effects in a commit that rendered the host, before JS renders again. */
  afterCards?: (() => void) | undefined;
}
const probe = (): Probe =>
  (globalThis as unknown as { __overlayHostTest: Probe }).__overlayHostTest;
Object.assign(globalThis, {
  __overlayHostTest: {
    shown: 0,
    ticks: 0,
    costs: [],
    keyboard: [],
    keyboardUp: false,
    reader: false,
    focused: 0,
    attached: new Set(),
    insetFrameHeight: 915,
  } satisfies Probe,
});

const WINDOW = { width: 412, height: 915, fontScale: 1 };
const SCRIM = "#000000";

const stubs = nativeStubs();
const [
  { OverlayHost },
  overlay,
  { runPressedAt },
  { useSlideToChoose },
  heldTouch,
  { CardHeadingContext, CardHeading },
  { useOverlayFlow },
  { MenuChoices },
  { fingerLeftAt },
] = await loadWithStubs<
  [
    typeof import("./OverlayHost.tsx"),
    typeof import("./overlay.ts"),
    typeof import("../motion/pressedRect.ts"),
    typeof import("./useSlideToChoose.ts"),
    typeof import("../motion/heldTouch.ts"),
    typeof import("./CardHeading.tsx"),
    typeof import("./flow.ts"),
    typeof import("./MenuChoices.tsx"),
    typeof import("../motion/fingerLeft.ts"),
  ]
>(
  [
    import.meta.resolve("./OverlayHost.tsx"),
    import.meta.resolve("./overlay.ts"),
    import.meta.resolve("../motion/pressedRect.ts"),
    import.meta.resolve("./useSlideToChoose.ts"),
    import.meta.resolve("../motion/heldTouch.ts"),
    import.meta.resolve("./CardHeading.tsx"),
    import.meta.resolve("./flow.ts"),
    import.meta.resolve("./MenuChoices.tsx"),
    import.meta.resolve("../motion/fingerLeft.ts"),
  ],
  {
    ...stubs,
    "react-native": stubModule(`
      export const ScrollView = "scroll-view", View = "view", Pressable = "pressable", Text = "text";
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
      export const TextInput = { State: { currentlyFocusedInput: () => probe().input } };
      export const useWindowDimensions = () => (${JSON.stringify(WINDOW)});
    `),
    "expo-haptics": stubModule(
      `export const selectionAsync = async () => void globalThis.__overlayHostTest.ticks++;`,
    ),
    "react-native-reanimated": countingReanimated,
    "@/motion/FlightLayer": stubModule(
      `const there = { get: () => 1 }; export const useFlightProgress = () => there;`,
    ),
    "./HeldPart": stubModule("export const HeldPart = ({ children }) => children;"),
    // As the real one: a gesture is one per \`usePanGesture\` call, and attaching one gesture to two
    // detectors at once throws (\`useDetectorAttachmentGuard\`).
    "react-native-gesture-handler": stubModule(`
      import { useLayoutEffect, useState } from ${JSON.stringify(import.meta.resolve("react"))};
      export const ScrollView = "gesture-scroll";
      export const GestureDetector = ({ gesture, children }) => {
        useLayoutEffect(() => {
          const attached = globalThis.__overlayHostTest.attached;
          if (attached.has(gesture))
            throw new Error("Using the same gesture instance across multiple GestureDetectors is not possible.");
          attached.add(gesture);
          return () => void attached.delete(gesture);
        }, [gesture]);
        return children;
      };
      export const usePanGesture = config => {
        const [gesture] = useState(() => ({}));
        gesture.config = config;
        globalThis.__overlaySheetDrag = config;
        return gesture;
      };
    `),
    "react-native-worklets": stubModule(`
      export const scheduleOnRN = (run, ...args) => run(...args);
      export const scheduleOnUI = (run, ...args) => run(...args);
    `),
    "react-native-safe-area-context": stubModule(
      `export const useSafeAreaInsets = () => ({ top: 24, bottom: 24, left: 0, right: 0 });
      export const useSafeAreaFrame = () => ({ x: 0, y: 0, width: 412, height: globalThis.__overlayHostTest.insetFrameHeight });`,
    ),
    "react-native-svg": stubModule(`
      export default "svg";
      export const Path = "path";
    `),
    "@/localisation/localisation": stubModule(
      `export const useLocalisation = () => ({ language: "en", strings: { settings: { close: "Close" }, library: { more: "More" }, itemActions: { expandMenu: "Expand menu", collapseMenu: "Collapse menu" } } });`,
    ),
    "@/glass/Glass": stubModule(`export const Glass = "glass";`),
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
      export const BACKDROP = { root: "backdrop" };
      import { useSyncExternalStore } from ${JSON.stringify(import.meta.resolve("react"))};
      const listeners = new Set();
      let height = 0;
      globalThis.__setChromeHeight = (next) => { height = next; for (const run of listeners) run(); };
      export const useFloatingChromeHeight = () => useSyncExternalStore(
        (run) => { listeners.add(run); return () => listeners.delete(run); }, () => height);
    `),
    "@/nowPlaying/ShuffleMenu": stubModule("export const useShuffleControl = () => ({})"),
    "@/playback/actionIcons": stubModule("export const ACTION_ICONS = {}"),
    "@/components/IconButton": stubModule('export const IconButton = "icon-button"'),
    "@tabler/icons-react-native/IconDots": stubModule('export default "dots"'),
    "./MenuRow": stubModule('export const MenuRow = "menu-row"'),
    // Drawn after the cards, so its layout effect runs once theirs have, in the same commit.
    "./ToastHost": stubModule(`
      import { useLayoutEffect } from ${JSON.stringify(import.meta.resolve("react"))};
      export const ToastHost = () => {
        useLayoutEffect(() => globalThis.__overlayHostTest.afterCards?.());
        return null;
      };
    `),
  },
);

/** How tall the veil lays out: the window, or taller when drawing edge to edge. */
let veilHeight = WINDOW.height;
let measuredCardHeight = 300;

/** A menu entry's place in the window: below the row, under a finger sliding down to it. */
const ENTRY = { x: 0, y: 300, width: 412, height: 56 };

/** Fabric answers a laid-out view's size: the veil's, and a card 300 dp tall; and an entry's place. */
const createNodeMock = (element: { props: unknown }) => ({
  offsetWidth: WINDOW.width,
  get offsetHeight() {
    return (element.props as { testID?: string }).testID !== "overlay-card"
      ? veilHeight
      : measuredCardHeight;
  },
  measureInWindow: (done: (x: number, y: number, width: number, height: number) => void) => {
    done(ENTRY.x, ENTRY.y, ENTRY.width, ENTRY.height);
  },
});

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => {
    overlay.dismissAllOverlays();
    // The stub's timing does not deliver completion callbacks.
    const { entries, prepared } = overlay.hostCards();
    for (const entry of entries) overlay.removeOverlay(entry.id);
    if (prepared) overlay.closeOverlay(prepared.id);
  });
  await act(() => renderer?.unmount());
  renderer = undefined;
  veilHeight = WINDOW.height;
  measuredCardHeight = 300;
  Object.assign(probe(), {
    keyboard: [],
    keyboardUp: false,
    reader: false,
    focused: 0,
    insetFrameHeight: WINDOW.height,
  });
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
    overlay.openOverlay({ label: "Shuffle", render: () => createElement("text", null, "x") });
  });
  assert.equal(host.root.findAll((node) => (node.type as unknown) === "svg").length, 0);
  const veil = host.root.findAll(
    (node) => (node.type as unknown) === "view" && flatStyle(node).backgroundColor === "#00000040",
  );
  assert.equal(veil.length, 1);
  assert.equal(flatStyle(veil[0] as ReactTestInstance).borderWidth, undefined);
});

test("an overlay that fills the window has no veil, card or glass, and hides the screens from a screen reader", async () => {
  probe().reader = true;
  const host = await mount();
  await act(() => {
    overlay.openOverlay({
      label: "Cover of Transa",
      fills: true,
      render: () => createElement("text", null, "cover"),
    });
  });
  const [fill] = host.root.findAll((node) => node.props.testID === "overlay-fill");
  assert.equal(fill?.findAll((node) => (node.type as unknown) === "text").length, 1);
  assert.equal(fill.findAll((node) => (node.type as unknown) === "glass").length, 0);
  assert.equal(
    host.root.findAll((node) => flatStyle(node).backgroundColor === "#00000040").length,
    0,
  );
  const [screens] = host.root.findAll((node) => node.props.nativeID === "backdrop");
  assert.equal(screens?.props.importantForAccessibility, "no-hide-descendants");
  await act(() => void overlay.dismissTopOverlay());
  assert.equal(screens.props.importantForAccessibility, "auto");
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

test("the idle menu shell renders for no change of the floating chrome; an open card follows it", async () => {
  const { __setChromeHeight: setChrome } = globalThis as unknown as {
    __setChromeHeight: (height: number) => void;
  };
  const host = await mount();
  try {
    probe().costs = [];
    // A push, a pop, Now Playing closing: the chrome under the menus changes height.
    await act(() => setChrome(136));
    await act(() => setChrome(72));
    assert.deepEqual(probe().costs, []);
    // The row reaches under the chrome: what shows of it ends where the chrome starts.
    const low = { left: 0, top: 800, right: 412, bottom: 856 };
    await act(() => {
      runPressedAt(
        low,
        () => overlay.openOverlay({ label: "Song", anchor: low, render: () => null }),
        { key: 9 },
      );
    });
    const holeHeight = () => {
      const [ring] = host.root.findAll((node) => flatStyle(node).borderWidth === 1004);
      return Number(flatStyle(ring!).height) - 2 * 1004;
    };
    const covered = holeHeight();
    assert.ok(covered < 56);
    await act(() => setChrome(0));
    assert.equal(holeHeight(), 56);
  } finally {
    await act(() => setChrome(0));
  }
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
  // The heading changes once, then the card is measured without it.
  assert.equal(commits - before, 3);
  assert.equal(host.root.findAll((node) => flatStyle(node).borderWidth !== undefined).length, 1);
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
  host.root.findAll(
    (node) => (node.type as unknown) === "view" && node.props.pointerEvents !== undefined,
  )[0]!;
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
        node.props.accessibilityLabel === undefined,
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
        node.props.accessibilityLabel === undefined,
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

test("closing a card someone types into takes the focus off its field (#2740)", async () => {
  await mount();
  let handle: ReturnType<typeof overlay.openOverlay> | undefined;
  await act(() => {
    handle = overlay.openOverlay({
      label: "Rename",
      align: "top",
      render: () => createElement("text", null, "Field"),
    });
  });
  let blurred = 0;
  probe().input = { blur: () => blurred++ };
  await act(() => handle!.close());
  probe().input = undefined;
  assert.equal(blurred, 1);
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

test("with a screen reader on a menu hides the floating preview bar too, and shows it again once closed (#1839)", async () => {
  probe().reader = true;
  await act(() => {
    renderer = create(
      createElement(
        OverlayHost,
        { floating: createElement("view", { testID: "preview-bar" }) } as Parameters<
          typeof OverlayHost
        >[0],
        createElement("view"),
      ),
      { createNodeMock },
    );
  });
  const host = renderer as ReactTestRenderer;
  const hidden = (): boolean => {
    for (
      let node = host.root.findByProps({ testID: "preview-bar" }).parent;
      node;
      node = node.parent
    ) {
      if (node.props.importantForAccessibility === "no-hide-descendants") return true;
    }
    return false;
  };
  assert.equal(hidden(), false);
  await openFromRow();
  assert.equal(hidden(), true);
  await act(() => overlay.dismissAllOverlays());
  assert.equal(hidden(), false);
});

// A menu about one thing opens as a bottom sheet (#2000).

/** The drag the open sheet gave the gesture handler (`usePanGesture`'s config). */
interface SheetDragConfig {
  readonly enabled: boolean;
  readonly onUpdate: (event: { translationY: number }) => void;
  readonly onDeactivate: (event: {
    translationY: number;
    velocityY: number;
    canceled: boolean;
  }) => void;
}
const sheetDrag = (): SheetDragConfig =>
  (globalThis as unknown as { __overlaySheetDrag: SheetDragConfig }).__overlaySheetDrag;

const openSheetFrom = async (
  row: typeof ROW,
  render: () => unknown = () => createElement("text", null, "Entry"),
  onDismiss?: () => void,
) =>
  act(() => {
    runPressedAt(
      row,
      () =>
        overlay.openOverlay({
          label: "Song",
          anchor: row,
          sheet: true,
          render: render as never,
          ...(onDismiss === undefined ? {} : { onDismiss }),
        }),
      { key: 9 },
    );
  });

/** The newest card: a closed one stays mounted under the test's Reanimated. */
const cardOf = (host: ReactTestRenderer) =>
  host.root
    .findAll(
      (node) => (node.type as unknown) === "view" && node.props.accessibilityLabel === "Song",
    )
    .at(-1)!;

test("a song sheet waiting for layout keeps Favorite out of reach until it can show", async () => {
  frames = [];
  measuredCardHeight = 0;
  const host = await mount();
  const { hold, state } = holding();
  await act(() => {
    runPressedAt(
      ROW,
      () =>
        overlay.openOverlay({
          label: "Song",
          sheet: true,
          render: () => createElement("text", null, "Favorite"),
        }),
      { key: 7, hold },
    );
  });
  state.hidden = false;
  await act(() => void overlay.revealPreparedFrom(7));
  const card = cardOf(host);
  assert.equal(flatStyle(card).opacity, 0);
  assert.equal(flatStyle(card).pointerEvents, "none");
  assert.equal(layerOf(host).props.importantForAccessibility, "no-hide-descendants");
  await act(() => card.props.onLayout({ nativeEvent: { layout: { height: 0 } } }));
  assert.equal(flatStyle(card).opacity, 0);
  measuredCardHeight = 300;
  await act(() => frameAt(1120));
  // Laid out in that frame, it comes in with the UI thread's next, as its veil did (#2396).
  frameAt(1137);
  assert.equal(flatStyle(card).opacity, 1);
  assert.equal(flatStyle(card).pointerEvents, "auto");
  assert.equal(layerOf(host).props.importantForAccessibility, "auto");
});

test("a sheet that never lays out dismisses once and releases Home", async () => {
  frames = [];
  measuredCardHeight = 0;
  const host = await mount();
  let dismissed = 0;
  await openSheetFrom(ROW, undefined, () => {
    dismissed++;
  });
  await act(() => frameAt(1000));
  assert.equal(dismissed, 0);
  await act(() => frameAt(1600));
  assert.equal(dismissed, 1);
  assert.equal(cardsIn(host), 0);
  assert.equal(overlay.isOverlayOpen(), false);
  assert.equal(frames.length, 0);
});

test("TalkBack waits for the sheet to draw before focusing its actions", async () => {
  frames = [];
  probe().reader = true;
  const host = await mount();
  await openSheetFrom(ROW);
  assert.equal(probe().focused, 0);
  assert.equal(layerOf(host).props.importantForAccessibility, "no-hide-descendants");
  await act(() => frameAt(1016));
  assert.equal(layerOf(host).props.importantForAccessibility, "auto");
  assert.equal(probe().focused, 1);
});

test("the idle menu keeps its glass and slots across sheets without retaining the last actions", async () => {
  const host = await mount();
  const glass = host.root.findByType("glass" as never);
  const slots = host.root.findAllByProps({ testID: "menu-row-slot" });
  assert.ok(slots.length > 1);
  assert.equal(layerOf(host).props.pointerEvents, "none");
  assert.equal(layerOf(host).props.importantForAccessibility, "no-hide-descendants");
  for (const label of ["first", "second"]) {
    await openSheetFrom(ROW, () => createElement("text", null, label));
    assert.equal(host.root.findByType("glass" as never), glass);
    assert.equal(host.root.findAllByProps({ testID: "menu-row-slot" })[0], slots[0]);
    assert.equal(cardsIn(host), 1);
    assert.equal(flatStyle(cardOf(host)).opacity, 1);
    const entry = overlay.hostCards().entries.at(-1)!;
    await act(() => overlay.removeOverlay(entry.id));
    assert.equal(cardsIn(host), 0);
    assert.equal(layerOf(host).props.pointerEvents, "none");
    assert.equal(host.root.findAllByType("text" as never).length, 0);
  }
});

test("a menu's sheet docks to the bottom edge at full width, the gesture bar's inset inside it", async () => {
  const host = await mount();
  await openSheetFrom(ROW);
  const style = flatStyle(cardOf(host));
  // The card measures 300 dp: placed by its foot, on the window's bottom, so it grows upward.
  assert.deepEqual(
    [style.left, style.top, style.bottom, style.width, style.maxHeight],
    [0, undefined, 0, 412, 915 - 24 - 48],
  );
  assert.deepEqual(
    [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderRadius],
    [24, 24, undefined],
  );
  // Room for the grabber on top; at its foot its own padding and the 24 dp gesture bar.
  assert.deepEqual([style.paddingTop, style.paddingBottom], [24, 16 + 24]);
  // Entered: no slide left, and drawn whole.
  assert.equal(style.opacity, 1);
  assert.deepEqual(style.transform, [{ translateY: 0 }]);
});

test("the sheet opens in the same place whatever row opened it", async () => {
  const host = await mount();
  await openSheetFrom(ROW);
  const high = flatStyle(cardOf(host));
  await act(() => overlay.dismissAllOverlays());
  await openSheetFrom({ left: 0, top: 700, right: 412, bottom: 756 });
  const low = flatStyle(cardOf(host));
  assert.deepEqual([high.left, high.bottom, high.width], [low.left, low.bottom, low.width]);
});

test("a sheet whose window ends above the navigation bar needs no padding at its foot", async () => {
  // The screen the insets are measured in is 24 dp taller than the veil: the bar lies below it.
  probe().insetFrameHeight = WINDOW.height + 24;
  const host = await mount();
  await openSheetFrom(ROW);
  assert.equal(flatStyle(cardOf(host)).paddingBottom, 16);
});

test("the sheet's heading drags it with a gesture of its own, beside the grabber's", async () => {
  await mount();
  let dismissed = 0;
  await openSheetFrom(
    ROW,
    () => createElement(CardHeading, null, createElement("text", null, "Song")),
    () => void dismissed++,
  );
  // The grabber's and the heading's: two gestures, attached at once without a throw.
  assert.equal(probe().attached.size, 2);
  const [grabber, heading] = [...probe().attached] as { config: SheetDragConfig }[];
  assert.notEqual(grabber, heading);
  // Both drag the one sheet.
  await act(() =>
    heading!.config.onDeactivate({ translationY: 120, velocityY: 0, canceled: false }),
  );
  assert.equal(overlay.isOverlayOpen(), false);
  assert.equal(dismissed, 1);
});

test("the sheet's veil is the scrim at a stronger strength than a dialog's, the row still clear", async () => {
  const host = await mount();
  await openSheetFrom(ROW);
  const ring = host.root.findAll((node) => flatStyle(node).borderWidth === 1004);
  assert.equal(ring.length, 1);
  assert.equal(flatStyle(ring[0] as ReactTestInstance).borderColor, "#0000008c");
});

test("a sheet always shows its heading, even with its row highlighted above the veil", async () => {
  await mount();
  const shown: boolean[] = [];
  const Heading = () => {
    shown.push(useContext(CardHeadingContext));
    return createElement("text", null, "Heading");
  };
  await openSheetFrom(ROW, () => createElement(Heading));
  assert.ok(shown.length > 0);
  assert.ok(shown.every(Boolean));
  await act(() => overlay.dismissAllOverlays());
  // A floating card from the same row starts at its entries: the highlight says what it's about.
  shown.length = 0;
  await openFromRow(() => createElement(Heading));
  assert.equal(shown.at(-1), false);
});

test("a sheet's entries run top to bottom", async () => {
  await mount();
  const flows: string[] = [];
  const Entries = () => {
    flows.push(useOverlayFlow());
    return createElement("text", null, "Entry");
  };
  // A row near the bottom: a floating card would open above it, its entries running up.
  await openSheetFrom({ left: 0, top: 800, right: 412, bottom: 856 }, () => createElement(Entries));
  assert.equal(flows.at(-1), "down");
});

test("dragging the sheet down past a third of its height closes it; a short drag keeps it", async () => {
  const host = await mount();
  let dismissed = 0;
  await openSheetFrom(ROW, undefined, () => void dismissed++);
  assert.equal(sheetDrag().enabled, true);
  await act(() => sheetDrag().onDeactivate({ translationY: 60, velocityY: 0, canceled: false }));
  assert.equal(overlay.isOverlayOpen(), true);
  await act(() => sheetDrag().onDeactivate({ translationY: 120, velocityY: 0, canceled: false }));
  assert.equal(overlay.isOverlayOpen(), false);
  assert.equal(dismissed, 1);
  // Leaving, it slides down by its own height, however long a frame the UI thread loses (#3358).
  const down = () => (flatStyle(cardOf(host)).transform as [{ translateY: number }])[0].translateY;
  frameAt(2000);
  assert.equal(down(), 0);
  frameAt(2100);
  assert.ok(down() > 0 && down() < 150);
  for (let at = 2120; at <= 2220; at += 20) frameAt(at);
  assert.deepEqual(flatStyle(cardOf(host)).transform, [{ translateY: 300 }]);
});

test("a fling down closes the sheet however short the drag", async () => {
  await mount();
  await openSheetFrom(ROW);
  await act(() => sheetDrag().onDeactivate({ translationY: 20, velocityY: 1200, canceled: false }));
  assert.equal(overlay.isOverlayOpen(), false);
});

test("Back and a tap on the veil close the sheet", async () => {
  const host = await mount();
  await openSheetFrom(ROW);
  assert.equal(overlay.dismissTopOverlay(), true);
  await act(() => undefined);
  assert.equal(overlay.isOverlayOpen(), false);
  await openSheetFrom(ROW);
  const veil = host.root
    .findAll(
      (node) => (node.type as unknown) === "pressable" && node.props.accessibilityLabel === "Close",
    )
    .at(-1);
  await act(() => veil?.props.onPress());
  assert.equal(overlay.isOverlayOpen(), false);
});

test("a floating card gives no drag: only a sheet closes by dragging", async () => {
  await mount();
  await openFromRow();
  assert.equal(sheetDrag().enabled, false);
});

test("a sheet prepared during the hold lays out unseen below the edge, and slides in at the delay", async () => {
  frames = [];
  const host = await mount();
  const { state, hold } = holding();
  await act(() => {
    runPressedAt(
      ROW,
      () =>
        overlay.openOverlay({
          label: "Song",
          anchor: ROW,
          sheet: true,
          render: () => createElement(Content),
        }),
      { key: 7, hold },
    );
  });
  const before = flatStyle(cardOf(host));
  assert.equal(before.opacity, 0);
  assert.deepEqual(before.transform, [{ translateY: 300 }]);
  frameAt(1116);
  assert.deepEqual(state.shown, [[1116, true]]);
  const after = flatStyle(cardOf(host));
  assert.equal(after.opacity, 1);
  assert.deepEqual(after.transform, [{ translateY: 0 }]);
});

/**
 * Prepares a sheet on the row known as 7 and plays the UI thread's frame at the delay right after
 * the commit that laid it out, while JS has yet to render the card again with its height (a weak
 * phone's busy JS thread, #2396). Gives what that frame showed, and the hold's state.
 */
const prepareSheetAndFrameBetweenRenders = async (host: ReactTestRenderer) => {
  const { state, hold } = holding();
  let seen: { shown: [number, boolean][]; opacity: unknown; transform: unknown } | undefined;
  probe().afterCards = () => {
    if (seen !== undefined || overlay.hostCards().prepared === null) return;
    frameAt(1116);
    const style = flatStyle(cardOf(host));
    seen = { shown: [...state.shown], opacity: style.opacity, transform: style.transform };
  };
  try {
    await act(() => {
      runPressedAt(
        ROW,
        () =>
          overlay.openOverlay({
            label: "Song",
            anchor: ROW,
            sheet: true,
            render: () => createElement(Content),
          }),
        { key: 7, hold },
      );
    });
  } finally {
    probe().afterCards = undefined;
  }
  return { seen, state };
};

test("a sheet prepared during the hold shows in a UI frame before JS renders it again (#2396)", async () => {
  frames = [];
  const host = await mount();
  const { seen } = await prepareSheetAndFrameBetweenRenders(host);
  assert.deepEqual(seen, { shown: [[1116, true]], opacity: 1, transform: [{ translateY: 0 }] });
});

/** Timed animations Reanimated has started, the stub's count: each one is an entrance's run. */
const timedAnimations = (): number =>
  (globalThis as unknown as { __waveTimedAnimations?: number }).__waveTimedAnimations ?? 0;

test("a prepared sheet comes in once: JS opening it after the UI thread showed it starts no entrance of its own (#2396)", async () => {
  frames = [];
  const host = await mount();
  const { state } = await prepareSheetAndFrameBetweenRenders(host);
  const shownAt = timedAnimations();
  state.hidden = false;
  await act(() => void overlay.revealPreparedFrom(7));
  frameAt(1133);
  assert.equal(timedAnimations(), shownAt);
  assert.equal(flatStyle(cardOf(host)).opacity, 1);
});

/** How long the last timed animation Reanimated started runs, in ms. */
const lastDuration = (): number | undefined =>
  (
    globalThis as unknown as { __waveTimedDurations?: (number | undefined)[] }
  ).__waveTimedDurations?.at(-1);

test("a sheet placed after its veil began joins the veil's entrance and ends with it (#2396)", async () => {
  frames = [];
  // Taller than the window: the sheet is placed only once JS renders it again, after the delay.
  veilHeight = 960;
  const host = await mount();
  const { state } = await prepareSheetAndFrameBetweenRenders(host);
  assert.deepEqual(state.shown, [[1116, false]]);
  // 64 ms into the veil's 140 ms fade: the card rises for the 76 ms the veil has left.
  const before = timedAnimations();
  frameAt(1180);
  assert.equal(timedAnimations(), before + 1);
  assert.equal(lastDuration(), 76);
  assert.equal(flatStyle(cardOf(host)).opacity, 1);
  state.hidden = false;
  await act(() => void overlay.revealPreparedFrom(7));
  assert.equal(timedAnimations(), before + 1);
});

test("a prepared card whose effects React runs again still comes in at the delay (#2396)", async () => {
  frames = [];
  // StrictMode runs a card's effects twice as it mounts: its UI-thread entrance is stopped and
  // started again. Under an open dialog, the sheet mounts a card of its own.
  await act(() => {
    renderer = create(
      createElement(StrictMode, null, createElement(OverlayHost, null, createElement("view"))),
      { createNodeMock },
    );
  });
  const host = renderer!;
  await act(() => {
    overlay.openOverlay({ label: "Dialog", render: () => createElement("text", null, "x") });
  });
  const { state, hold } = holding();
  await act(() => {
    runPressedAt(
      ROW,
      () =>
        overlay.openOverlay({
          label: "Song",
          anchor: ROW,
          sheet: true,
          render: () => createElement(Content),
        }),
      { key: 7, hold },
    );
  });
  frameAt(1116);
  assert.deepEqual(state.shown, [[1116, true]]);
  assert.equal(flatStyle(cardOf(host)).opacity, 1);
});

test("a sheet placed after its veil came in shows at once, with no entrance of its own (#2396)", async () => {
  frames = [];
  veilHeight = 960;
  const host = await mount();
  await prepareSheetAndFrameBetweenRenders(host);
  const before = timedAnimations();
  frameAt(1300);
  assert.equal(timedAnimations(), before);
  const style = flatStyle(cardOf(host));
  assert.equal(style.opacity, 1);
  assert.deepEqual(style.transform, [{ translateY: 0 }]);
});

test("a sheet laid out against a window its veil outgrows waits for the render that moves its foot", async () => {
  frames = [];
  veilHeight = 960;
  const host = await mount();
  const { seen, state } = await prepareSheetAndFrameBetweenRenders(host);
  assert.deepEqual(seen?.shown, [[1116, false]]);
  assert.equal(seen?.opacity, 0);
  // Placed once JS has rendered it against the veil.
  frameAt(1133);
  assert.deepEqual(state.shown, [
    [1116, false],
    [1133, true],
  ]);
  assert.equal(flatStyle(cardOf(host)).opacity, 1);
});

test("the idle shell highlights the measured row at the native deadline without a JS render", async () => {
  frames = [];
  const host = await mount();
  const before = commits;
  const layer = layerOf(host);
  const shell = host.root.findByProps({ testID: "overlay-card" });
  const shown: number[] = [];
  const arm = () =>
    armMenuPreview(() => ({ rect: ROW, radius: undefined }), {
      touchAt: 1000,
      delayMs: 110,
      onChrome: false,
      shown: (at) => void shown.push(at),
    });
  const stop = arm()!;
  frameAt(1109);
  assert.equal(flatStyle(layer).display, "none");
  frameAt(1116);
  assert.deepEqual(shown, [1116]);
  assert.equal(flatStyle(layer).display, "flex");
  assert.equal(flatStyle(shell).opacity, 1);
  assert.equal(flatStyle(host.root.findByProps({ testID: "preview-tint" })).top, ROW.top);
  assert.equal(commits, before);
  stop();
  assert.equal(flatStyle(layer).display, "none");
  arm()!();
  frameAt(1132);
  assert.deepEqual(shown, [1116]);
  assert.equal(flatStyle(layer).display, "none");
});

test("with JS busy, a finger the UI thread saw leave before the delay brings no veil", async (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const host = await mount();
  const layer = layerOf(host);
  const shown: number[] = [];
  const preview = (touchAt: number) => {
    frames = [];
    return armMenuPreview(() => ({ rect: ROW, radius: undefined }), {
      touchAt,
      delayMs: 110,
      onChrome: false,
      shown: (at) => void shown.push(at),
    })!;
  };
  // JS never says the finger lifted: nothing here stops the preview.
  const stop = preview(1000);
  frameAt(1016);
  now = 1080;
  fingerLeftAt.set(performance.now());
  frameAt(1116);
  frameAt(1133);
  assert.equal(flatStyle(layer).display, "none");
  assert.deepEqual(shown, []);
  stop();
  // The next touch, which stays, still brings it.
  const stopNext = preview(2000);
  frameAt(2116);
  assert.deepEqual(shown, [2116]);
  stopNext();
});

test("with JS busy, a prepared card stays unseen once the UI thread saw the finger leave early", async () => {
  frames = [];
  const host = await mount();
  const { hold, state } = holding();
  await prepareFromRow(hold);
  fingerLeftAt.set(1080);
  frameAt(1116);
  frameAt(1133);
  assert.equal(veilOpacity(host), 0);
  assert.deepEqual(state.shown, []);
  await act(() => overlay.dropPreparedFrom(7));
  fingerLeftAt.set(0);
});

test("a finger that lifts after the delay leaves its menu coming in", async () => {
  frames = [];
  const host = await mount();
  const { hold, state } = holding();
  await prepareFromRow(hold);
  // JS opened it by its own timer; the UI thread's frame comes after the lift.
  await act(() => void overlay.revealPreparedFrom(7));
  fingerLeftAt.set(1115);
  frameAt(1116);
  assert.equal(state.shown.length, 1);
  assert.ok((veilOpacity(host) as number) > 0);
  fingerLeftAt.set(0);
});

test("a dropped sheet's pending frame cannot open the next hold early", async () => {
  frames = [];
  const host = await mount();
  const prepare = (touchAt: number) => {
    const { hold, state } = holding();
    hold.touchAt = touchAt;
    runPressedAt(
      ROW,
      () =>
        overlay.openOverlay({ label: "Song", sheet: true, render: () => createElement(Content) }),
      { key: 7, hold },
    );
    return state;
  };
  const states: ReturnType<typeof holding>["state"][] = [];
  await act(() => void states.push(prepare(1000)));
  await act(() => overlay.dropPreparedFrom(7));
  await act(() => void states.push(prepare(1050)));
  frameAt(1116);
  assert.deepEqual(
    states.map((state) => state.shown),
    [[], []],
  );
  assert.equal(flatStyle(cardOf(host)).opacity, 0);
  frameAt(1164);
  assert.deepEqual(
    states.map((state) => state.shown),
    [[], [[1164, true]]],
  );
});

test("an anchored menu takes over the preview without showing a second sheet", async () => {
  frames = [];
  const host = await mount();
  const idleLayer = layerOf(host);
  const { hold } = holding();
  const shown: number[] = [];
  armMenuPreview(() => ({ rect: ROW, radius: undefined }), {
    touchAt: hold.touchAt,
    delayMs: hold.delayMs,
    onChrome: false,
    shown: (at) => void shown.push(at),
  });
  await prepareFromRow(hold);
  frameAt(1116);
  assert.equal(veilOpacity(host), 1);
  assert.equal(flatStyle(idleLayer).display, "none");
  assert.deepEqual(shown, []);
});

const menu = () =>
  createElement(MenuChoices, {
    cards: [],
    entries: [{ action: "goToAlbum", label: "Album", onPress: () => {} }],
    more: [{ action: "delete", label: "Delete", onPress: () => {} }],
  });

test("a sheet rules off groups, leaving related actions together", async () => {
  const host = await mount();
  const entry = (
    action: "magicQueue" | "goToAlbum" | "goToArtist" | "share" | "editSong" | "delete",
  ) => ({
    action,
    label: action,
    onPress: () => {},
  });
  await openSheetFrom(ROW, () =>
    createElement(MenuChoices, {
      cards: [],
      entries: [entry("magicQueue"), entry("goToAlbum"), entry("goToArtist")],
      more: [entry("share"), entry("editSong"), entry("delete")],
    }),
  );
  const rows = host.root.findAll((node) => (node.type as unknown) === "menu-row");
  assert.deepEqual(
    rows.map((row) => row.props.divider),
    [true, false, true, false, true, false],
  );
});

test("a cover preview leaves the expanded menu mounted underneath it", async () => {
  const host = await mount();
  await openSheetFrom(ROW, menu);
  const handle = () => host.root.findByProps({ testID: "menu-expansion" });
  await act(() => handle().props.onPress());
  const expanded = handle();
  await act(() => {
    overlay.openOverlay({
      label: "Cover",
      fills: true,
      render: () => createElement("text", null, "cover"),
    });
  });
  assert.equal(handle(), expanded);
  const cover = overlay.hostCards().entries.at(-1)!;
  assert.equal(cover.request.fills, true);
  await act(() => overlay.removeOverlay(cover.id));
  assert.equal(handle(), expanded);
  assert.equal(handle().props.accessibilityState.expanded, true);
});

test("pulling up reveals the sheet's extra actions, then one downward fling closes it", async () => {
  const host = await mount();
  await openSheetFrom(ROW, menu);
  const handle = () =>
    host.root.findByProps({ accessibilityRole: "button", accessibilityLabel: "Expand menu" });
  assert.equal(handle().props.accessibilityState.expanded, false);
  // The top edge clips hit slop, so the whole touch target belongs inside the sheet.
  assert.equal(flatStyle(handle()).height, 48);
  const labels = host.root
    .findAll((node) => (node.type as unknown) === "menu-row")
    .map((row) => row.props.label);
  assert.deepEqual(labels, ["Album", "Delete"]);
  const swipe = (translationY: number, velocityY = 0, canceled = false) =>
    act(() => sheetDrag().onDeactivate({ translationY, velocityY, canceled }));
  await swipe(-80, 0, true);
  assert.equal(handle().props.accessibilityState.expanded, false);
  await swipe(-80);
  assert.equal(
    host.root.findByProps({ accessibilityLabel: "Collapse menu" }).props.accessibilityState
      .expanded,
    true,
  );
  await swipe(20, 1200);
  assert.equal(overlay.isOverlayOpen(), false);
});

test("dragging the expanded sheet down folds its extra rows, then moves it, with one haptic", async () => {
  const host = await mount();
  await openSheetFrom(ROW, menu);
  const handle = () => host.root.findByProps({ testID: "menu-expansion" });
  const expanded = () => handle().props.accessibilityState.expanded;
  const extra = () => {
    let node = host.root.findByProps({ label: "Delete" }).parent!;
    while (flatStyle(node).overflow !== "hidden") node = node.parent!;
    return Number(flatStyle(node).height);
  };
  const lowered = () =>
    (flatStyle(cardOf(host)).transform as readonly { translateY: number }[])[0]!.translateY;
  const pull = (translationY: number) => act(() => sheetDrag().onUpdate({ translationY }));
  const release = (translationY: number, velocityY = 0, canceled = false) =>
    act(() => sheetDrag().onDeactivate({ translationY, velocityY, canceled }));
  await act(() => handle().props.onPress());
  // The entrance ends at once here, so the sheet stands in its place.
  const full = extra();
  const foot = lowered();
  const ticks = probe().ticks;

  await pull(20);
  assert.equal(extra(), full - 20);
  assert.equal(lowered(), foot);
  const rows = full - 32;
  await pull(rows + 30);
  assert.equal(extra(), 32);
  assert.equal(lowered(), foot + 30);
  await pull(rows + 40);
  assert.equal(probe().ticks, ticks + 1);

  // A cancelled drag and a short one spring back; a longer one reduces.
  await release(rows + 40, 0, true);
  assert.deepEqual([expanded(), extra(), lowered()], [true, full, foot]);
  await release(10);
  assert.deepEqual([expanded(), extra()], [true, full]);
  await release(rows);
  assert.deepEqual([expanded(), extra(), lowered()], [false, 32, foot]);
  assert.equal(overlay.isOverlayOpen(), true);
  // From reduced, a drag down closes as before.
  await release(120);
  assert.equal(overlay.isOverlayOpen(), false);
});

test("expanding again before the fold ends keeps the reduced height it had", async () => {
  const host = await mount();
  await openSheetFrom(ROW, menu);
  const toggle = () =>
    act(() => host.root.findByProps({ testID: "menu-expansion" }).props.onPress());
  const layCard = (height: number) =>
    act(() => cardOf(host).props.onLayout({ nativeEvent: { layout: { height } } }));
  await layCard(200);
  await toggle();
  await layCard(600);
  // Folding has started, and the last layout read is still the expanded one.
  await toggle();
  await toggle();
  await act(() => sheetDrag().onDeactivate({ translationY: 160, velocityY: 0, canceled: false }));
  // 160 dp is past the fold and half of 200, and not of 600.
  assert.equal(overlay.isOverlayOpen(), false);
});

test("the preview can't be pressed or read until expanded, and a tap outside dismisses either size", async () => {
  const host = await mount();
  await openSheetFrom(ROW, menu);
  const toggle = () =>
    act(() => host.root.findByProps({ testID: "menu-expansion" }).props.onPress());
  const hidden = () => {
    for (let node = host.root.findByProps({ label: "Delete" }).parent; node; node = node.parent) {
      if (
        node.props.pointerEvents === "none" &&
        node.props.importantForAccessibility === "no-hide-descendants"
      )
        return true;
    }
    return false;
  };
  assert.equal(hidden(), true);
  await toggle();
  assert.equal(hidden(), false);
  await toggle();
  assert.equal(hidden(), true);
  await toggle();
  await act(() => host.root.findByProps({ accessibilityLabel: "Close" }).props.onPress());
  assert.equal(overlay.isOverlayOpen(), false);
});

test("a long expanded list scrolls up and back to the top before a downward pull can close it", async () => {
  const host = await mount();
  await openSheetFrom(ROW, menu);
  await act(() => host.root.findByProps({ testID: "menu-expansion" }).props.onPress());
  const viewport = host.root
    .findAll(
      (node) =>
        (node.type as unknown) === "view" &&
        node.props.collapsable === false &&
        !!node.props.onLayout,
    )
    .at(-1)!;
  const layout = (node: ReactTestInstance, height: number) =>
    act(() => node.props.onLayout({ nativeEvent: { layout: { height } } }));
  await layout(viewport, 300);
  await layout(viewport.children[0] as ReactTestInstance, 600);
  const scroll = () => host.root.findByType("gesture-scroll" as never);
  const scrollTo = (y: number) =>
    act(() => scroll().props.onScroll({ nativeEvent: { contentOffset: { y } } }));
  assert.equal(scroll().props.requireToFail.config.enabled, true);
  assert.equal(scroll().props.requireToFail.config.failOffsetY[0], -8);
  await scrollTo(80);
  assert.equal(scroll().props.requireToFail.config.enabled, false);
  // Pulled by its handle, the sheet moves with its rows where they are.
  const clip = () => {
    let node = host.root.findByProps({ label: "Delete" }).parent!;
    while (flatStyle(node).overflow !== "hidden") node = node.parent!;
    return flatStyle(node).height;
  };
  const full = clip();
  await act(() => sheetDrag().onUpdate({ translationY: 20 }));
  assert.equal(clip(), full);
  await scrollTo(0);
  assert.equal(scroll().props.requireToFail.config.enabled, true);
  await act(() => sheetDrag().onUpdate({ translationY: 20 }));
  assert.equal(clip(), Number(full) - 20);
});
