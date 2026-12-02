import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import {
  animationCounts,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  stubModule,
} from "../perf/renderHarness.ts";

// #1646: a long-press menu's row is light. It was a full `Press` (an animated pressable with its
// own shared values, styles and subscriptions); now it is a plain pressable.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ MenuRow }] = await loadWithStubs<[typeof import("./MenuRow.tsx")]>(
  [import.meta.resolve("./MenuRow.tsx")],
  {
    ...nativeStubs(),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#ffffff";`),
    "@/playback/actionIcons": stubModule(`
      export const ACTION_ICONS = new Proxy({}, { get: () => "ActionIcon" });
    `),
  },
);

test("a menu row is a plain pressable: no animation of its own, and a tap or TalkBack runs it", async () => {
  resetAnimationCounts();
  let ran = 0;
  let renderer: ReturnType<typeof create> | undefined;
  await act(() => {
    renderer = create(
      createElement(MenuRow, {
        action: "playNext",
        label: "Play Next",
        accessibilityHint: "Closes the menu",
        onPress: () => void ran++,
      }),
    );
  });
  assert.deepEqual(animationCounts(), { sharedValues: 0, animatedStyles: 0 });
  const press = renderer!.root.findByType("pressable" as never);
  assert.equal(press.props.accessibilityRole, "button");
  assert.equal(press.props.accessibilityLabel, "Play Next");
  assert.equal(press.props.accessibilityHint, "Closes the menu");
  // TalkBack's activation and a tap both reach `onPress`.
  await act(() => press.props.onPress());
  assert.equal(ran, 1);
  // Touched, it dims as a `Press` would; untouched it doesn't.
  assert.equal(press.props.style({ pressed: true }).opacity, 0.65);
  assert.equal(press.props.style({ pressed: false }).opacity, 1);
  await act(() => renderer!.unmount());
});
