import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ ShareDestinations }] = await loadWithStubs<[typeof import("./ShareDestinations.tsx")]>(
  [import.meta.resolve("./ShareDestinations.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(
      'export const ScrollView="scroll", View="view", ActivityIndicator="spinner", useWindowDimensions=()=>({fontScale:2});',
    ),
    "@/motion/MotionSwap": stubModule("export const MotionSwap=({children})=>children;"),
    "@/motion/Press": stubModule('export const Press="button";'),
    "@/motion/Crossfade": stubModule('export const Crossfade="fade";'),
    "@/components/Text": stubModule('export const Text="text";'),
    "@/theme/useThemeColor": stubModule('export const useThemeColor=()=> "ink";'),
  },
);

test("only the busy destination swaps its glyph as a link arrives and retries", () => {
  let tree!: ReactTestRenderer;
  let taps = 0;
  const link = { key: "link", label: "Link", icon: () => null, onPress: () => taps++ };
  const draw = (loading: boolean) => {
    const element = createElement(ShareDestinations, {
      destinations: [
        { ...link, loading },
        { ...link, key: "save", label: "Save" },
      ],
    });
    act(() => {
      if (tree) tree.update(element);
      else tree = create(element);
    });
    return tree.root.findAllByType("button" as never);
  };
  try {
    const [first, second] = draw(true);
    const glyph = () => first!.findByType("fade" as never).props.swapKey;
    const busy = glyph();
    assert.equal(first!.props.disabled, true);
    second!.props.onPress();
    assert.equal(draw(false)[0], first);
    assert.notEqual(glyph(), busy);
    assert.equal(first!.props.disabled, false);
    first!.props.onPress();
    assert.equal(draw(true)[1], second);
    assert.equal(glyph(), busy);
    assert.equal(taps, 2);
  } finally {
    act(() => tree.unmount());
  }
});
