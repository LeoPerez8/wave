import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs } from "../perf/renderHarness.ts";

// The closed player re-rendered its surface in every long-press menu's first frame (#2239):
// it follows the cards only while it handles Back.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [overlay] = await loadWithStubs<[typeof import("./overlay.ts")]>(
  [import.meta.resolve("./overlay.ts")],
  nativeStubs(),
);

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => {
    renderer?.unmount();
    for (const { id } of overlay.hostCards().entries) overlay.removeOverlay(id);
  });
  renderer = undefined;
});

const mount = async (following: boolean) => {
  const seen: boolean[] = [];
  const Probe = ({ on }: { on: boolean }) => {
    seen.push(overlay.useCardsShownWhile(on));
    return null;
  };
  await act(() => {
    renderer = create(createElement(Probe, { on: following }));
  });
  return {
    seen,
    follow: (on: boolean) => act(() => renderer?.update(createElement(Probe, { on }))),
  };
};

const openCard = () =>
  act(() => {
    overlay.openOverlay({ label: "Menu", render: () => null });
  });

test("a player that doesn't handle Back renders nothing as a card opens", async () => {
  const { seen } = await mount(false);
  await openCard();
  assert.deepEqual(seen, [false]);
});

test("a player that handles Back hears the card open", async () => {
  const { seen } = await mount(true);
  await openCard();
  assert.deepEqual(seen, [false, true]);
});

test("a card already open counts once the player starts handling Back", async () => {
  const { seen, follow } = await mount(false);
  await openCard();
  await follow(true);
  assert.deepEqual(seen, [false, true]);
});
