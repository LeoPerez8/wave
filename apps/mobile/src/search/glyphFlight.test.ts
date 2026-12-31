import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle, flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { iconStubs, loadWithStubs, stubImports } from "../perf/renderHarness.ts";

// The Search button's glyph flies into the field, which draws its underline behind it and then
// says what to type. The field itself is there, and takes the keyboard, from the first frame.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const urls = [
  import.meta.resolve("./glyphFlight.tsx"),
  import.meta.resolve("./SearchField.tsx"),
  import.meta.resolve("../motion/FlightLayer.tsx"),
  import.meta.resolve("../motion/flight.ts"),
] as const;
const [glyph, { SearchField }, { FlightLayer }, { endFlight }] = await loadWithStubs<
  [
    typeof import("./glyphFlight.tsx"),
    typeof import("./SearchField.tsx"),
    typeof import("../motion/FlightLayer.tsx"),
    typeof import("../motion/flight.ts"),
  ]
>(urls, {
  ...flightStubs,
  ...stubImports(
    urls.slice(0, 2),
    /^react$|^@wave\/core$|motion\/(flight|FlightLayer|measureRect)$|(glyphFlight|useTypedText)$/,
    {
      "@/catalog/grid": { CELL: "8", grid: "{ row: 48, stateCell: 32 }" },
      "@/localisation/localisation": {
        useLocalisation: "() => ({ strings: { playbackText: {} } })",
        currentLocalisation: "() => ({ strings: { playbackText: {} } })",
      },
      "@/components/IconButton": { IconButton: '"button"' },
      "@/components/RecognizeIcon": { RecognizeIcon: '"icon"' },
      "@/components/TextField": { TextField: '"field"' },
      "@/motion/Crossfade": { Crossfade: "({ children }) => children" },
      "@/components/textVariants": { textStyle: "() => ({})" },
    },
  ),
  ...flightStubs,
  ...iconStubs({ IconSearch: "search", IconX: "x" }),
});

let tree: ReactTestRenderer;
const field = { left: 24, top: 120, right: 48, bottom: 144 };
const button = { left: 330, top: 760, right: 354, bottom: 784 };

const draw = (value: string) =>
  createElement(
    Fragment,
    null,
    createElement(FlightLayer),
    createElement(SearchField, { value, onChange: () => {}, glyphFlight: glyph.SEARCH_GLYPH }),
  );
const pass = (ms: number) =>
  act(async () => {
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });
const styles = (): Record<string, unknown>[] =>
  tree.root
    .findAll((node: ReactTestInstance) => (node.type as unknown) === "view")
    .map(({ props }) => drawnStyle(props.style));
const line = () => {
  const style = styles().find(({ transformOrigin }) => transformOrigin === "right")!;
  return (style["transform"] as [{ scaleX: number }])[0].scaleX;
};
const words = () => {
  let node = tree.root.findAll((each) => (each.type as unknown) === "field")[0]!.parent!;
  while ((node.type as unknown) !== "view") node = node.parent!;
  return drawnStyle(node.props.style)["opacity"];
};

beforeEach(async () => {
  phone.scale = 1;
  phone.running.clear();
  glyph.searchButtonGlyph.current = viewAt(() => button) as never;
  await act(async () => {
    tree = create(draw(""), { createNodeMock: () => viewAt(() => field) });
  });
});

afterEach(async () => {
  await act(async () => tree.unmount());
  endFlight(glyph.SEARCH_GLYPH);
});

test("the underline and then the words follow the glyph in, and rest there", async () => {
  assert.deepEqual([line(), words()], [1, 1]);
  await act(async () => glyph.sendSearchGlyph());
  assert.deepEqual([line(), words()], [0, 0]);
  await pass(364);
  assert.ok(line() > 0.3 && line() < 0.6, String(line()));
  await pass(200);
  assert.deepEqual([line(), words()], [1, 1]);
});

test("what is typed while the glyph is on its way shows at once", async () => {
  await act(async () => glyph.sendSearchGlyph());
  await act(async () => tree.update(draw("b")));
  assert.equal(words(), 1);
});

test("leaving halfway turns the glyph round, and the field is whole for the next visit", async () => {
  await act(async () => glyph.sendSearchGlyph());
  await pass(390);
  const reached = line();
  await act(async () => glyph.recallSearchGlyph());
  await pass(60);
  assert.ok(line() < reached);
  await pass(400);
  assert.deepEqual([line(), words()], [1, 1]);
});

test("with Remove animations the field is whole at once", async () => {
  phone.scale = 0;
  await act(async () => glyph.sendSearchGlyph());
  assert.deepEqual([line(), words()], [1, 1]);
});
