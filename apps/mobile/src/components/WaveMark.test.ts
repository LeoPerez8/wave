import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// Home's waves flow from frames drawn ahead (#1998): drawn while the flow waits to start, once per
// size, never in the render that starts it, and never for the still logo.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const core = JSON.stringify(import.meta.resolve("@wave/core"));

const counting = stubModule(`
  import { logoIconPaths as draw } from ${core};
  export * from ${core};
  export const drawn = [];
  export const logoIconPaths = (box) => { drawn.push(box); return draw(box); };
`);

const [{ WaveMark }, { drawn }] = await loadWithStubs<
  [typeof import("./WaveMark.tsx"), { drawn: { size: number; phase?: number }[] }]
>([import.meta.resolve("./WaveMark.tsx"), counting], {
  "@wave/core": counting,
  "react-native-svg": stubModule(`export default "svg"; export const Path = "path";`),
  "react-native-reanimated": stubModule(`
    export const createAnimatedComponent = (component) => component;
    export const useAnimatedProps = (read) => read();
  `),
});

/** Flow frames drawn since the last call (logo paths drawn at a phase). */
const framesDrawn = (): number => {
  const count = drawn.filter((box) => box.phase !== undefined).length;
  drawn.length = 0;
  return count;
};

const phase = { get: () => 0, set: () => {} } as never;

type MarkProps = Parameters<typeof WaveMark>[0];

const render = (props: MarkProps): ReactTestRenderer => {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(WaveMark, props));
  });
  return renderer!;
};

test("the still logo draws no flow frames", () => {
  framesDrawn();
  render({ size: 23, colour: "#fff" });
  assert.equal(framesDrawn(), 0);
});

test("a flow's frames are drawn while it waits, so the render that starts it draws none", () => {
  framesDrawn();
  const mark = render({ size: 24, colour: "#fff", flow: { phase, running: false } });
  assert.ok(framesDrawn() > 0, "drawn ahead");
  assert.equal(mark.root.findAllByType("path" as never).length, 2);
  act(() =>
    mark.update(
      createElement(WaveMark, { size: 24, colour: "#fff", flow: { phase, running: true } }),
    ),
  );
  assert.equal(framesDrawn(), 0);
});

test("frames are kept: a later flow at the same size draws none", () => {
  render({ size: 25, colour: "#fff", flow: { phase, running: true } });
  assert.ok(framesDrawn() > 0);
  render({ size: 25, colour: "#fff", flow: { phase, running: false } });
  render({ size: 25, colour: "#fff", flow: { phase, running: true } });
  assert.equal(framesDrawn(), 0);
});

test("two sizes flowing at once (Home's title, a Listening now line) each keep their frames", () => {
  render({ size: 26, colour: "#fff", flow: { phase, running: true } });
  render({ size: 13, colour: "#fff", flow: { phase, running: true } });
  assert.ok(framesDrawn() > 0);
  render({ size: 26, colour: "#fff", flow: { phase, running: true } });
  render({ size: 13, colour: "#fff", flow: { phase, running: true } });
  render({ size: 13, colour: "#fff", flow: { phase, running: true } });
  assert.equal(framesDrawn(), 0, "neither size draws its frames again");
});
