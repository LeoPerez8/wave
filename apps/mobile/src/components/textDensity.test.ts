import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, memo } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// React Native hands a mounted text to Android again only when its words or styles change, so
// after a new display size a text nothing else changed stayed at the old one (#2749).

const phone = { scale: 2.625, listeners: new Set<() => void>(), drawn: [] as string[] };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __phone: phone });
const react = JSON.stringify(import.meta.resolve("react"));

const [{ PlainText, Text }, { TextDensityProvider }] = await loadWithStubs<
  [typeof import("./Text.tsx"), typeof import("./TextDensityProvider.ts")]
>([import.meta.resolve("./Text.tsx"), import.meta.resolve("./TextDensityProvider.ts")], {
  ...nativeStubs(),
  "react-native": stubModule(`
    import { createElement, useEffect, useSyncExternalStore } from ${react};
    const phone = globalThis.__phone;
    export const Text = props => {
      useEffect(() => void phone.drawn.push(props.children), []);
      return createElement("text", props);
    };
    const subscribe = listener => { phone.listeners.add(listener); return () => phone.listeners.delete(listener); };
    export const useWindowDimensions = () => ({ fontScale: 1, scale: useSyncExternalStore(subscribe, () => phone.scale) });
  `),
});

test("a new display size draws every mounted text again, one nothing else changes included", () => {
  const Row = memo(function Row() {
    return [
      createElement(Text, { key: 1, variant: "body" }, "Lark Ashby"),
      createElement(Text, { key: 2, variant: "body", animated: true }, "The playing title"),
      createElement(PlainText, { key: 3 }, "Play"),
      createElement(Text, { key: 4, variant: "title3" }, "Silver Rivers"),
    ];
  });
  const words = ["Lark Ashby", "The playing title", "Play", "Silver Rivers"];
  let tree!: ReactTestRenderer;
  act(() => void (tree = create(createElement(TextDensityProvider, null, createElement(Row)))));
  assert.deepEqual(phone.drawn, words);

  phone.drawn = [];
  phone.scale = 3;
  act(() => phone.listeners.forEach((listener) => listener()));
  assert.deepEqual(phone.drawn, words);
  act(() => tree.unmount());
});
