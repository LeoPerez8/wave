import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { type ComponentProps, createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// A card's entries sit in a scroll view only when they overflow it (#1642).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ CardEntries }, { OverlayFlowContext }] = await loadWithStubs<
  [typeof import("./CardEntries.tsx"), typeof import("./flow.ts")]
>([import.meta.resolve("./CardEntries.tsx"), import.meta.resolve("./flow.ts")], {
  ...nativeStubs(),
  "react-native-gesture-handler": stubModule('export const ScrollView = "gesture-scroll";'),
  "react-native": stubModule(`
    export const View = "view", ScrollView = "scroll-view", Text = "text";
  `),
});

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => renderer?.unmount());
  renderer = undefined;
});

let scrolledToEnd = 0;
const createNodeMock = () => ({ scrollToEnd: () => void scrolledToEnd++ });

const mount = async (flow: "down" | "up" = "down", onOverflowChange?: (o: boolean) => void) => {
  await act(() => {
    renderer = create(
      createElement(
        OverlayFlowContext,
        { value: flow },
        createElement(
          CardEntries,
          { onOverflowChange } as ComponentProps<typeof CardEntries>,
          createElement("text", null, "Entry"),
        ),
      ),
      { createNodeMock },
    );
  });
  return renderer as ReactTestRenderer;
};

const scrollsIn = (host: ReactTestRenderer) =>
  host.root.findAll((node) => (node.type as unknown) === "scroll-view").length;

/** The views that report a layout: the list's viewport, then its entries. */
const laidOut = (host: ReactTestRenderer) =>
  host.root.findAll((node) => typeof node.type === "string" && node.props.onLayout !== undefined);
const layOut = (node: ReactTestInstance, height: number) =>
  act(() => node.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height } } }));

test("entries that fit sit in no scroll view", async () => {
  const host = await mount();
  assert.equal(scrollsIn(host), 0);
  const [viewport, entries] = laidOut(host);
  await layOut(entries!, 400);
  await layOut(viewport!, 400);
  assert.equal(scrollsIn(host), 0);
});

test("entries that overflow scroll, and report it", async () => {
  const reports: boolean[] = [];
  const host = await mount("down", (overflows) => void reports.push(overflows));
  const [viewport, entries] = laidOut(host);
  await layOut(entries!, 900);
  await layOut(viewport!, 400);
  assert.equal(scrollsIn(host), 1);
  assert.equal(reports.at(-1), true);
});

test("entries running up that overflow open scrolled to the first one", async () => {
  scrolledToEnd = 0;
  const host = await mount("up");
  const [viewport, entries] = laidOut(host);
  await layOut(entries!, 900);
  await layOut(viewport!, 400);
  assert.equal(scrollsIn(host), 1);
  assert.ok(scrolledToEnd > 0);
});
