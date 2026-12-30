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
const pressableRenders = () => (globalThis as unknown as Record<string, number>)[RENDERS_KEY] ?? 0;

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

const pressables = (renderer: ReactTestRenderer) =>
  renderer.root.findAll((node) => (node.type as unknown) === "pressable");

test(`mounting ${TILES} tiles and rows makes no press animation until one is touched`, async () => {
  resetAnimationCounts();
  let renderer: ReactTestRenderer | undefined;
  const started = performance.now();
  await act(() => {
    renderer = create(shelf());
  });
  const mountMs = performance.now() - started;
  const atMount = { ...animationCounts() };
  console.log(
    `[1423] ${TILES} press targets: ${atMount.sharedValues} shared values, ${atMount.animatedStyles} animated styles, mount ${mountMs.toFixed(1)} ms`,
  );
  try {
    assert.deepEqual(atMount, { sharedValues: 0, animatedStyles: 0 });
    // The responder can grant (press in) before the touch-start handler runs.
    await act(() => pressables(renderer!)[3]!.props.onPressIn?.({ nativeEvent: {} }));
    await act(() => pressables(renderer!)[3]!.props.onTouchStart?.({ nativeEvent: {} }));
    assert.deepEqual(
      { ...animationCounts() },
      { sharedValues: 2, animatedStyles: 1 },
      "only the touched target animates",
    );
    const style = [pressables(renderer!)[3]!.props.style].flat(3).at(-1) as {
      opacity: number;
    };
    assert.ok(style.opacity < 1, "the touched target dims as it is pressed");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a first touch renders the press once, to attach its animation", async () => {
  resetAnimationCounts();
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(shelf());
  });
  try {
    const before = pressableRenders();
    await act(() => pressables(renderer!)[3]!.props.onTouchStart?.({ nativeEvent: {} }));
    assert.equal(pressableRenders() - before, 1, "one render of the touched press, none other");
    assert.deepEqual({ ...animationCounts() }, { sharedValues: 2, animatedStyles: 1 });
    await act(() => pressables(renderer!)[3]!.props.onPressIn?.({ nativeEvent: {} }));
    const style = [pressables(renderer!)[3]!.props.style].flat(3).at(-1) as { opacity: number };
    assert.ok(style.opacity < 1, "the touched target dims as it is pressed");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a press shown highlighted animates from its first frame", async () => {
  resetAnimationCounts();
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        Press,
        { highlighted: true, onPress: noop } as unknown as Parameters<typeof Press>[0],
        createElement("text", null, "x"),
      ),
    );
  });
  try {
    assert.deepEqual({ ...animationCounts() }, { sharedValues: 2, animatedStyles: 1 });
    const style = [pressables(renderer!)[0]!.props.style].flat(3).at(-1) as { opacity: number };
    assert.ok(style.opacity < 1, "highlighted looks pressed");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a tap dims an unavailable tile from its own opacity and gives it back", async () => {
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(
      createElement(
        CardTile,
        { width: 120, label: "Gone", onPress: noop, unavailable: true } as unknown as Parameters<
          typeof CardTile
        >[0],
        "Gone",
      ),
    );
  });
  const target = () => pressables(renderer)[0]!;
  const opacity = () => Object.assign({}, ...[target().props.style].flat(3)).opacity as number;
  try {
    assert.equal(opacity(), 0.4);
    await act(() => target().props.onTouchStart({ nativeEvent: {} }));
    await act(() => target().props.onPressIn({ nativeEvent: {} }));
    assert.ok(opacity() < 0.4);
    await act(() => target().props.onPressOut({ nativeEvent: {} }));
    assert.equal(opacity(), 0.4);
  } finally {
    await act(() => renderer.unmount());
  }
});
