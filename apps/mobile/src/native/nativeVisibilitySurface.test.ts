import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { uiFrame } from "../perf/renderHarness.ts";
import { loadSurface } from "./nativeVisibilitySurfaceHarness.ts";

test("the canvas loads Now Playing and hides inactive content without native view support", async () => {
  const [{ NativeVisibilitySurface }, { makeMutable }] = await loadSurface(null, "web");
  const value = makeMutable(1);
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(NativeVisibilitySurface, {
        value,
        boundary: 0,
        relation: "above",
        handlesBack: true,
        onSurfaceBack: () => {},
      }),
    );
  });
  uiFrame();
  try {
    const { props } = tree.root.findByType("view" as never);
    assert.equal(props.animatedProps.importantForAccessibility, "auto");
    assert.equal(props.handlesBack, undefined);
    assert.equal(props.onSurfaceBack, undefined);
    value.set(0);
    uiFrame();
    assert.equal(props.animatedProps.importantForAccessibility, "no-hide-descendants");
    assert.equal(props.style[1].opacity, 0);
    assert.equal(props.style[1].pointerEvents, "none");
  } finally {
    await act(() => tree.unmount());
  }
});
