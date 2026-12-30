/// <reference types="node" />
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const announced: string[] = [];
Object.assign(globalThis, { __toastAnnounced: announced });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const react = JSON.stringify(import.meta.resolve("react"));
const [{ ToastHost }, { currentToast, showToast }] = await loadWithStubs<
  [typeof import("./ToastHost.tsx"), typeof import("./toast.ts")]
>([import.meta.resolve("./ToastHost.tsx"), import.meta.resolve("./toast.ts")], {
  ...nativeStubs(),
  "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    export { default } from "${countingReanimated}";
    export const useReducedMotion = () => Boolean(globalThis.__toastReduced);
  `),
  "react-native": stubModule(`
    export const View = "view", Text = "text";
    export const AccessibilityInfo = {
      announceForAccessibility: (line) => void globalThis.__toastAnnounced.push(line),
      getRecommendedTimeoutMillis: () => new Promise(() => {}),
    };
  `),
  "react-native-gesture-handler": stubModule(`
    import { createElement } from ${react};
    export const GestureDetector = (props) => createElement("detector", props);
    export const usePanGesture = (value) => value, useTapGesture = (value) => value;
    export const useExclusiveGestures = (...all) => all;
  `),
  "react-native-safe-area-context": stubModule(
    `export const useSafeAreaInsets = () => ({ top: 0, bottom: 0, left: 0, right: 0 });`,
  ),
  "react-native-worklets": stubModule(
    `export const scheduleOnRN = (run, ...args) => run(...args);`,
  ),
  "@/catalog/grid": stubModule(`export const CELL = 8, grid = { margin: 24 };`),
  "@/chrome/chrome": stubModule(`export const BACKDROP = { root: "root" }, chrome = { gap: 8 };`),
  "@/components/Text": stubModule(
    `import { createElement } from ${react};
     export const Text = (props) => createElement("text", props);`,
  ),
  "@/glass/Glass": stubModule(`export const Glass = () => null;`),
  "@/motion/bounce": stubModule(`export const useBounceSpring = () => ({});`),
  "@/localisation/localisation": stubModule(
    `import { catalogueOf } from ${core};
     export const useLocalisation = () => ({ strings: catalogueOf("en") });`,
  ),
  "./useEnterAndLeave": stubModule(`
    export const useEnterAndLeave = ({ id, leaving, remove }) => {
      if (leaving) globalThis.__toastGone = () => remove(id);
      return { get: () => 1 };
    };`),
});

let host: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => host?.unmount());
  currentToast.set(null);
  announced.length = 0;
});
const pill = async () => {
  await act(() => {
    host = create(createElement(ToastHost));
  });
  return host!.root.find((node) => node.props["accessible"] === true);
};

test("a screen reader hears what happened and that Undo is there", async () => {
  void showToast("Removed from Queue", { label: "Undo", run: () => {} });
  const shown = await pill();
  assert.deepEqual(announced, ["Removed from Queue, Undo"]);
  assert.equal(shown.props["accessibilityLabel"], "Removed from Queue, Undo");
});

test("Wave closing with a toast showing ends it, so what waits on it goes on", async () => {
  let ended = false;
  void showToast("Playlist deleted", { label: "Undo", run: () => {} }).then(() => {
    ended = true;
  });
  await pill();
  await act(async () => host!.unmount());
  assert.equal(ended, true);
  assert.equal(currentToast.get(), null);
});

test("a toast without an action reads its line alone", async () => {
  void showToast("Saved Mix");
  const shown = await pill();
  assert.deepEqual(announced, ["Saved Mix"]);
  assert.equal(shown.props["accessibilityLabel"], "Saved Mix");
});

test("the line gives way to the action, which never shrinks", async () => {
  void showToast("A line long enough to wrap", { label: "Undo", run: () => {} });
  await pill();
  const [line, action] = host!.root.findAll((node) => String(node.type) === "text");
  assert.match(String(line?.props["className"]), /\bshrink\b/);
  assert.equal((action?.props["style"] as { flexShrink?: number } | undefined)?.flexShrink, 0);
});

test("Undo's touch area reaches past the pill, and a tap beside it dismisses the toast", async () => {
  let undone = 0;
  const undo = { label: "Undo", run: () => void undone++ };
  const areas = async () => {
    await pill();
    const label = host!.root.findAll((node) => String(node.type) === "text")[1]!;
    await act(() => label.props["onLayout"]({ nativeEvent: { layout: { x: 180 } } }));
    const detectors = host!.root.findAll((node) => String(node.type) === "detector");
    assert.equal(detectors.length, 2);
    return detectors.map((node) => ({
      style: node.findAll((child) => String(child.type) === "view")[0]!.props["style"],
      tap: () => act(() => node.props["gesture"][1].onActivate()),
    }));
  };

  void showToast("Removed from Queue", undo);
  const [, action] = await areas();
  // The whole 16dp gap before the label, up to the status bar, and 16dp past the end and bottom.
  assert.deepEqual(action!.style, { left: 164, right: -16, top: -8, bottom: -16 });
  await action!.tap();
  assert.equal(undone, 1);

  await act(() => host!.unmount());
  void showToast("Removed from Queue", undo);
  const [line] = await areas();
  await line!.tap();
  assert.equal(undone, 1);
  assert.equal(currentToast.get()?.leaving, true);
});

test("a newer toast comes in while the one it replaces fades away, silent and untouchable (#3310)", async () => {
  void showToast("First");
  await pill();
  const first = host!.root.find((node) => node.props["accessible"] === true);
  await act(() => void showToast("Second"));
  const lines = () =>
    host!.root
      .findAll((node) => String(node.type) === "text")
      .map((node) => node.props["children"] as string);
  assert.deepEqual(lines(), ["First", "Second"]);
  assert.equal(
    host!.root.findAll((node) => node.props["accessible"] === true)[0],
    first,
    "the old pill goes on from where it was",
  );
  assert.deepEqual(announced, ["First", "Second"]);
  assert.ok(
    host!.root.findAllByProps({
      pointerEvents: "none",
      importantForAccessibility: "no-hide-descendants",
    }).length > 0,
  );
  await act(() => (globalThis as unknown as { __toastGone: () => void }).__toastGone());
  assert.deepEqual(lines(), ["Second"]);
  assert.equal(currentToast.get()?.text, "Second");
});

test("with animations removed a newer toast takes the place at once", async () => {
  Object.assign(globalThis, { __toastReduced: true });
  try {
    void showToast("First");
    await pill();
    await act(() => void showToast("Second"));
    assert.equal(host!.root.findAll((node) => node.props["accessible"] === true).length, 1);
  } finally {
    Object.assign(globalThis, { __toastReduced: false });
  }
});
