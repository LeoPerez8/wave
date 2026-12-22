/// <reference types="node" />
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const announced: string[] = [];
Object.assign(globalThis, { __toastAnnounced: announced });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const react = JSON.stringify(import.meta.resolve("react"));
const [{ ToastHost }, { currentToast, showToast }] = await loadWithStubs<
  [typeof import("./ToastHost.tsx"), typeof import("./toast.ts")]
>([import.meta.resolve("./ToastHost.tsx"), import.meta.resolve("./toast.ts")], {
  ...nativeStubs(),
  "react-native": stubModule(`
    export const View = "view", Text = "text";
    export const AccessibilityInfo = {
      announceForAccessibility: (line) => void globalThis.__toastAnnounced.push(line),
      getRecommendedTimeoutMillis: () => new Promise(() => {}),
    };
  `),
  "react-native-gesture-handler": stubModule(`
    export const GestureDetector = ({ children }) => children;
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
  "./useEnterAndLeave": stubModule(`export const useEnterAndLeave = () => ({ get: () => 1 });`),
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
