import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { mapperCounts, resetMappers, uiFrame } from "../perf/renderHarness.ts";
import { loadSurface } from "./nativeVisibilitySurfaceHarness.ts";

// #2247: a native visibility surface follows its shared value on the UI thread and changes the
// view only where the value crosses its boundary (or the target page turns). A spring's other
// frames run one small reaction per surface and send nothing; a React render restarts nothing.
// Worklets are built as Metro builds them, so Reanimated's subscriptions are the phone's.

const NATIVE = { presented: true, surfaceActive: true, drawsHidden: true };
const HEIGHT = 800;

/** A spring's frames from [from] to [to], overshooting a little past [to] before it rests. */
const spring = (from: number, to: number, frames = 24): number[] => {
  const steps = Array.from({ length: frames }, (_, i) => {
    const t = (i + 1) / frames;
    return from + (to - from) * (1 - Math.cos(t * Math.PI * 1.1) * (1 - t));
  });
  steps.push(to);
  return steps;
};

type Sent = Readonly<Record<string, unknown>>;
type Surface = { props: { animatedProps: Sent; style: readonly [unknown, Sent] } };
const shown = (surface: Surface) => ({
  presented: surface.props.animatedProps.presented as boolean,
  active: surface.props.animatedProps.surfaceActive as boolean,
  touches: surface.props.style[1].pointerEvents as string,
  opacity: surface.props.style[1].opacity as number,
});

const mountSheet = async () => {
  const [{ NativeVisibilitySurface }, { makeMutable }] = await loadSurface(NATIVE);
  const offset = makeMutable(HEIGHT);
  const height = makeMutable(HEIGHT);
  const element = () =>
    createElement(NativeVisibilitySurface, {
      value: offset,
      boundary: height,
      relation: "below",
      drawsHidden: true,
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(element());
  });
  uiFrame();
  const surface = tree.root.findByType("WaveTabSurface" as never) as unknown as Surface;
  return {
    offset,
    surface,
    // The sheet re-renders its surface as it opens and settles (`shown`, `settled`).
    rerender: () => act(() => tree.update(element())),
    unmount: () => act(() => tree.unmount()),
  };
};

test("opening Now Playing presents the player in the frame its offset crosses, and only then", async () => {
  const sheet = await mountSheet();
  try {
    assert.deepEqual(shown(sheet.surface), {
      presented: false,
      active: false,
      touches: "none",
      opacity: 1,
    });
    resetMappers();
    await sheet.rerender();
    const frames = spring(HEIGHT, 0);
    const presented: boolean[] = [];
    for (const [i, at] of frames.entries()) {
      sheet.offset.set(at);
      uiFrame();
      presented.push(shown(sheet.surface).presented);
      if (i === frames.length / 2) await sheet.rerender();
    }
    await sheet.rerender();
    assert.deepEqual(
      presented,
      frames.map(() => true),
      "presented in the first frame below the boundary, without a React render",
    );
    assert.deepEqual(shown(sheet.surface), {
      presented: true,
      active: true,
      touches: "auto",
      opacity: 1,
    });
    // One crossing: the props and the style each sent once; one reaction run per frame.
    assert.deepEqual(mapperCounts(), { starts: 0, runs: frames.length + 2, pushes: 2 });
  } finally {
    await sheet.unmount();
  }
});

test("closing Now Playing hides the player only as its offset reaches the boundary", async () => {
  const sheet = await mountSheet();
  try {
    sheet.offset.set(0);
    uiFrame();
    resetMappers();
    await sheet.rerender();
    const frames = spring(0, HEIGHT);
    const presented = frames.map((at) => {
      sheet.offset.set(at);
      uiFrame();
      return shown(sheet.surface).presented;
    });
    await sheet.rerender();
    assert.deepEqual(
      presented,
      frames.map((at) => at < HEIGHT),
    );
    // Closed, it stays drawn below the screen (#2237) and lets touches through (#2223).
    assert.deepEqual(shown(sheet.surface), {
      presented: false,
      active: false,
      touches: "none",
      opacity: 1,
    });
    assert.deepEqual(mapperCounts(), { starts: 0, runs: frames.length + 2, pushes: 2 });
  } finally {
    await sheet.unmount();
  }
});

test("the native surface owns its accessibility: JS sends no importantForAccessibility", async () => {
  const sheet = await mountSheet();
  try {
    assert.equal("importantForAccessibility" in sheet.surface.props.animatedProps, false);
  } finally {
    await sheet.unmount();
  }
});

test("turning from the player to the Queue: one page takes touches at a time, and each changes only at its crossings", async () => {
  const [{ NativeVisibilitySurface }, { makeMutable }] = await loadSurface(NATIVE);
  const position = makeMutable(0);
  const target = makeMutable<"player" | "queue">("player");
  const page = (screen: "player" | "queue") =>
    createElement(NativeVisibilitySurface, {
      key: screen,
      value: position,
      boundary: screen === "player" ? 1 : 0,
      relation: screen === "player" ? "below" : "above",
      target,
      page: screen,
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement("pages", null, page("player"), page("queue")));
  });
  uiFrame();
  try {
    const [player, queue] = tree.root.findAllByType(
      "WaveTabSurface" as never,
    ) as unknown as Surface[];
    assert.equal(shown(player!).touches, "auto");
    assert.equal(shown(queue!).presented, false);
    resetMappers();
    // The turn begins: the Queue is the target before the pages move.
    target.set("queue");
    uiFrame();
    assert.deepEqual(shown(player!), {
      presented: true,
      active: false,
      touches: "none",
      opacity: 1,
    });
    const frames = spring(0, 1);
    for (const at of frames) {
      position.set(at);
      uiFrame();
      const touched = [player!, queue!].filter((surface) => shown(surface).touches === "auto");
      assert.ok(touched.length <= 1, "never two pages taking touches");
    }
    assert.deepEqual(shown(queue!), { presented: true, active: true, touches: "auto", opacity: 1 });
    assert.deepEqual(shown(player!), {
      presented: false,
      active: false,
      touches: "none",
      opacity: 0,
    });
    // Player: active -> shown (turn) -> hidden (end); Queue: hidden -> active (first frame).
    // Each change sends its props and its style once: 3 changes, 6 sends.
    const { pushes, starts } = mapperCounts();
    assert.deepEqual({ pushes, starts }, { pushes: 6, starts: 0 });
  } finally {
    await act(() => tree.unmount());
  }
});
