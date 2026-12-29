import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, memo } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// React Native hands a mounted text to Android again only when its words or styles change, so
// after a new display or text size a text or field nothing else changed stayed at the old one
// (#2749, #2834).

const phone = {
  scale: 2.625,
  fontScale: 1,
  listeners: new Set<() => void>(),
  drawn: [] as string[],
  inputs: [] as string[],
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __phone: phone });
const react = JSON.stringify(import.meta.resolve("react"));

const [{ PlainText, Text }, { TextDensityProvider }, { TextField }] = await loadWithStubs<
  [
    typeof import("./Text.tsx"),
    typeof import("./TextDensityProvider.ts"),
    typeof import("./TextField.tsx"),
  ]
>(
  [
    import.meta.resolve("./Text.tsx"),
    import.meta.resolve("./TextDensityProvider.ts"),
    import.meta.resolve("./TextField.tsx"),
  ],
  {
    ...nativeStubs(),
    "react-native": stubModule(`
    import { createElement, useEffect, useSyncExternalStore } from ${react};
    const phone = globalThis.__phone;
    export const Text = props => {
      useEffect(() => void phone.drawn.push(props.children), []);
      return createElement("text", props);
    };
    export const TextInput = props => {
      useEffect(() => void phone.inputs.push((props.value ?? "") + "|" + (props.placeholder ?? "")), []);
      return createElement("input", props);
    };
    const subscribe = listener => { phone.listeners.add(listener); return () => phone.listeners.delete(listener); };
    export const useWindowDimensions = () => {
      useSyncExternalStore(subscribe, () => phone.scale + "/" + phone.fontScale);
      return { scale: phone.scale, fontScale: phone.fontScale };
    };
  `),
    "@/theme/useThemeColor": stubModule(`
    export const useThemeColor = names => (Array.isArray(names) ? names : [names]).map(() => "#ffffff");
  `),
  },
);

const Row = memo(function Row() {
  return [
    createElement(Text, { key: 1, variant: "body" }, "Lark Ashby"),
    createElement(Text, { key: 2, variant: "body", animated: true }, "The playing title"),
    createElement(PlainText, { key: 3 }, "Play"),
    createElement(Text, { key: 4, variant: "title3" }, "Silver Rivers"),
    createElement(TextField, { key: 5, value: "Morning", placeholder: "Search albums" }),
  ];
});
const words = ["Lark Ashby", "The playing title", "Play", "Silver Rivers"];
const fields = ["Morning|Search albums"];

test("a new display size redraws every mounted text and field", () => {
  let tree!: ReactTestRenderer;
  act(() => void (tree = create(createElement(TextDensityProvider, null, createElement(Row)))));
  assert.deepEqual(phone.drawn, words);
  assert.deepEqual(phone.inputs, fields);

  phone.drawn = [];
  phone.inputs = [];
  phone.scale = 3;
  act(() => phone.listeners.forEach((listener) => listener()));
  assert.deepEqual(phone.drawn, words);
  assert.deepEqual(phone.inputs, fields);
  act(() => tree.unmount());
});

test("a new text size redraws every mounted title and field, not only those that changed", () => {
  phone.scale = 2.625;
  phone.drawn = [];
  phone.inputs = [];
  let tree!: ReactTestRenderer;
  act(() => void (tree = create(createElement(TextDensityProvider, null, createElement(Row)))));
  assert.deepEqual(phone.drawn, words);
  assert.deepEqual(phone.inputs, fields);

  phone.drawn = [];
  phone.inputs = [];
  phone.fontScale = 1.3;
  act(() => phone.listeners.forEach((listener) => listener()));
  assert.deepEqual(phone.drawn, words);
  assert.deepEqual(phone.inputs, fields);
  act(() => tree.unmount());
});
