import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Profiler, createElement } from "react";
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
}
const probe = (): Probe =>
  (globalThis as unknown as { __overlayHostTest: Probe }).__overlayHostTest;
Object.assign(globalThis, { __overlayHostTest: { shown: 0 } satisfies Probe });

const WINDOW = { width: 412, height: 915, fontScale: 1 };
const SCRIM = "#000000";

const stubs = nativeStubs();
const [{ OverlayHost }, overlay, { runPressedAt }] = await loadWithStubs<
  [
    typeof import("./OverlayHost.tsx"),
    typeof import("./overlay.ts"),
    typeof import("../motion/pressedRect.ts"),
  ]
>(
  [
    import.meta.resolve("./OverlayHost.tsx"),
    import.meta.resolve("./overlay.ts"),
    import.meta.resolve("../motion/pressedRect.ts"),
  ],
  {
    ...stubs,
    "react-native": stubModule(`
      export const View = "view", Pressable = "pressable", Text = "text";
      export const StyleSheet = { hairlineWidth: 1, absoluteFill: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }, create: styles => styles };
      export const AccessibilityInfo = { sendAccessibilityEvent() {} };
      export const BackHandler = { addEventListener: () => ({ remove() {} }) };
      export const Keyboard = { dismiss() {}, metrics: () => undefined, addListener: () => ({ remove() {} }) };
      export const useWindowDimensions = () => (${JSON.stringify(WINDOW)});
    `),
    "react-native-reanimated": countingReanimated,
    "react-native-worklets": stubModule(
      `export const scheduleOnRN = (run, ...args) => run(...args);`,
    ),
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
    "@/glass/Glass": stubModule(`export const Glass = () => null;`),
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
      export const useFloatingChromeHeight = () => 0;
    `),
    "./ToastHost": stubModule(`export const ToastHost = () => null;`),
  },
);

/** How tall the veil lays out: the window, or taller when drawing edge to edge. */
let veilHeight = WINDOW.height;

/** Fabric answers a laid-out view's size: the veil's, and a card 300 dp tall. */
const createNodeMock = (element: { props: unknown }) => ({
  offsetWidth: WINDOW.width,
  offsetHeight:
    (element.props as { accessibilityLabel?: string }).accessibilityLabel === undefined
      ? veilHeight
      : 300,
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
  // The heading changes once, then the card is measured without it.
  assert.equal(commits - before, 3);
  assert.equal(host.root.findAll((node) => flatStyle(node).borderWidth !== undefined).length, 1);
});
