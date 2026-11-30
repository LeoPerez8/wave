import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  animationCounts,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const RENDERS_KEY = "__wavePressableRenders";
const SIGNALS_KEY = "__wavePressSignals";
const globals = globalThis as unknown as Record<string, unknown>;
const pressableRenders = () => (globals[RENDERS_KEY] as number | undefined) ?? 0;
const signals = () => (globals[SIGNALS_KEY] as [string, number][] | undefined) ?? [];

const stubs = nativeStubs();
const [{ CardTile, CardRow }, { Press }] = await loadWithStubs<
  [typeof import("../catalog/cards/CardParts.tsx"), typeof import("./Press.tsx")]
>([import.meta.resolve("../catalog/cards/CardParts.tsx"), import.meta.resolve("./Press.tsx")], {
  ...stubs,
  // Each Pressable render counted: what Press re-renders with it.
  "react-native": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export * from ${JSON.stringify(stubs["react-native"])};
    export const Pressable = props => {
      globalThis.${RENDERS_KEY} = (globalThis.${RENDERS_KEY} ?? 0) + 1;
      return createElement("pressable", props);
    };
  `),
});

type PressProps = Parameters<typeof Press>[0];

const TILES = 150;
const noop = () => {};

const shelf = () =>
  createElement(
    "view",
    null,
    Array.from({ length: TILES }, (_, i) =>
      i % 2 === 0
        ? createElement(
            CardTile,
            {
              key: i,
              width: 120,
              label: `Album ${i}`,
              onPress: noop,
              onLongPress: noop,
            } as unknown as Parameters<typeof CardTile>[0],
            createElement("text", null, `Album ${i}`),
          )
        : createElement(CardRow, {
            key: i,
            lead: null,
            title: `Artist ${i}`,
            detail: "12 songs",
            onPress: noop,
          }),
    ),
  );

const find = (renderer: ReactTestRenderer, type: string) =>
  renderer.root.findAll((node) => (node.type as unknown) === type);

test(`mounting ${TILES} tiles and rows makes no animation, and a touch none either`, async () => {
  resetAnimationCounts();
  let renderer: ReactTestRenderer | undefined;
  const started = performance.now();
  await act(() => {
    renderer = create(shelf());
  });
  const mountMs = performance.now() - started;
  console.log(
    `[1610] ${TILES} press targets: mount ${mountMs.toFixed(1)} ms (${((mountMs * 1000) / TILES).toFixed(0)} µs per press), ${pressableRenders()} Pressable renders`,
  );
  try {
    assert.deepEqual({ ...animationCounts() }, { sharedValues: 0, animatedStyles: 0 });
    assert.equal(find(renderer!, "pressBox").length, TILES, "each press is one native box");
    const pressable = find(renderer!, "pressable")[3]!;
    await act(() => pressable.props.onTouchStart?.({ nativeEvent: {} }));
    await act(() => pressable.props.onPressIn?.({ nativeEvent: { timestamp: 1 } }));
    assert.deepEqual({ ...animationCounts() }, { sharedValues: 0, animatedStyles: 0 });
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a touch renders no press: the box draws it", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(shelf());
  });
  try {
    const before = pressableRenders();
    const pressable = find(renderer!, "pressable")[3]!;
    await act(() => pressable.props.onTouchStart?.({ nativeEvent: {} }));
    await act(() => pressable.props.onPressIn?.({ nativeEvent: { timestamp: 1 } }));
    await act(() => pressable.props.onPressOut?.({ nativeEvent: { timestamp: 2 } }));
    assert.equal(pressableRenders() - before, 0);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("the press tells its box when JS presses in and out, with the touch's time", async () => {
  globals[SIGNALS_KEY] = [];
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        Press,
        { onPress: noop } as unknown as PressProps,
        createElement("text", null, "x"),
      ),
    );
  });
  try {
    const pressable = find(renderer!, "pressable")[0]!;
    await act(() => pressable.props.onPressIn?.({ nativeEvent: { timestamp: 120.5 } }));
    await act(() => pressable.props.onPressOut?.({ nativeEvent: { timestamp: 260 } }));
    assert.deepEqual(signals(), [
      ["in", 120.5],
      ["out", 260],
    ]);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a highlighted press hands the highlight to its box", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        Press,
        { highlighted: true, depth: 0.02, onPress: noop } as unknown as Parameters<typeof Press>[0],
        createElement("text", null, "x"),
      ),
    );
  });
  try {
    const box = find(renderer!, "pressBox")[0]!;
    assert.equal(box.props.highlighted, true);
    assert.equal(box.props.depth, 0.02);
    assert.equal(box.props.pressEnabled, true);
    assert.deepEqual({ ...animationCounts() }, { sharedValues: 0, animatedStyles: 0 });
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a disabled press's box doesn't move", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        Press,
        { disabled: true, onPress: noop } as unknown as PressProps,
        createElement("text", null, "x"),
      ),
    );
  });
  try {
    assert.equal(find(renderer!, "pressBox")[0]!.props.pressEnabled, false);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("the press's place goes on the box and its look inside", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        Press,
        {
          onPress: noop,
          style: { marginTop: 8, flex: 1, padding: 12, borderRadius: 16 },
        } as unknown as PressProps,
        createElement("text", null, "x"),
      ),
    );
  });
  try {
    assert.deepEqual(find(renderer!, "pressBox")[0]!.props.style, { marginTop: 8, flex: 1 });
    const inner = find(renderer!, "pressable")[0]!.props.style as Record<string, unknown>;
    assert.deepEqual(inner, { flexGrow: 1, padding: 12, borderRadius: 16 });
  } finally {
    await act(() => renderer?.unmount());
  }
});
