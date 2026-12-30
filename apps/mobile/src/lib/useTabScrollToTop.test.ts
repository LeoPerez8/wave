import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { NavigationContext } from "expo-router/build/react-navigation/core/NavigationContext";

import { useTabScrollToTop } from "./useTabScrollToTop.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

test("only the active playlist tab listens for a tab re-tap", async () => {
  const listeners = new Set<(event: { defaultPrevented?: boolean }) => void>();
  const scrolled: { y: number; animated: boolean }[] = [];
  const navigation = {
    isFocused: () => true,
    getState: () => ({ type: "stack", index: 0 }),
    getParent: () => undefined,
    addListener: (_name: string, listener: (event: { defaultPrevented?: boolean }) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const ref = {
    current: { scrollTo: (position: { y: number; animated: boolean }) => scrolled.push(position) },
  };
  function Hook({ active }: { active: boolean }) {
    useTabScrollToTop(ref, active);
    return null;
  }
  const draw = (active: boolean) =>
    createElement(
      NavigationContext,
      { value: navigation as never },
      createElement(Hook, { active }),
    );
  const previousFrame = globalThis.requestAnimationFrame;
  Object.assign(globalThis, { requestAnimationFrame: (run: (time: number) => void) => run(0) });
  let tree!: ReturnType<typeof create>;
  await act(() => {
    tree = create(draw(false));
  });
  try {
    assert.equal(listeners.size, 0);
    await act(() => tree.update(draw(true)));
    assert.equal(listeners.size, 1);
    listeners.values().next().value?.({});
    assert.deepEqual(scrolled, [{ y: 0, animated: true }]);
    await act(() => tree.update(draw(false)));
    assert.equal(listeners.size, 0);
    assert.deepEqual(scrolled, [{ y: 0, animated: true }]);
  } finally {
    await act(() => tree.unmount());
    if (previousFrame === undefined) Reflect.deleteProperty(globalThis, "requestAnimationFrame");
    else Object.assign(globalThis, { requestAnimationFrame: previousFrame });
  }
});
