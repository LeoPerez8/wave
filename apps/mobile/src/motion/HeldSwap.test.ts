import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle, flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ HeldSwap }] = await loadWithStubs<[typeof import("./HeldSwap.tsx")]>(
  [import.meta.resolve("./HeldSwap.tsx")],
  flightStubs,
);

let tree: ReactTestRenderer | undefined;
let picture = false;
/** Says that the picture of a song is loaded, for one that has to be. */
let loads: Record<string, () => void> | undefined;
const show = (song: string, active = true) =>
  act(async () => {
    const props = {
      swapKey: song,
      active,
      picture,
      children: loads
        ? (loaded: () => void) => {
            loads![song] = loaded;
            return createElement("song" as never, { name: song });
          }
        : createElement("song" as never, { name: song }),
    };
    const swap = createElement(HeldSwap, props);
    if (tree) tree.update(swap);
    else tree = create(swap);
  });
const pass = (ms: number) =>
  act(async () => Array.from(phone.running.values()).forEach((tick) => tick(ms)));
/** Each song drawn, from the lowest up, with how much of it shows. */
const drawn = () =>
  tree!.root
    .findAll((node) => String(node.type) === "song")
    .map((node) => {
      let view = node.parent!;
      while (view.props["style"] === undefined) view = view.parent!;
      return `${node.props["name"]} ${Number(drawnStyle(view.props["style"])["opacity"]).toFixed(1)}`;
    });

beforeEach(async () => {
  phone.scale = 1;
  phone.running.clear();
  picture = false;
  loads = undefined;
  if (tree) await act(async () => tree!.unmount());
  tree = undefined;
  await show("a");
});

test("the old song stays whole until frames run, and is almost gone as the new one comes", async () => {
  await show("b");
  assert.deepEqual(drawn(), ["a 1.0", "b 0.0"], "in the commit, on a phone with no frame to spare");
  await pass(63);
  assert.deepEqual(drawn(), ["a 0.2", "b 0.0"]);
  await pass(117);
  assert.deepEqual(drawn(), ["b 1.0"]);
});

test("a second song during the change shows on the fade under way (#3358)", async () => {
  await show("b");
  await pass(63);
  await show("c");
  assert.deepEqual(drawn(), ["a 0.2", "c 0.0"]);
  await pass(117);
  assert.deepEqual(drawn(), ["c 1.0"]);
});

test("a picture holds whole under the next, which goes on coming in under a third", async () => {
  picture = true;
  await show("b");
  await pass(90);
  assert.deepEqual(drawn(), ["a 1.0", "b 0.5"]);
  const [old] = tree!.root.findAll((node) => String(node.type) === "song");
  await show("c");
  assert.deepEqual(drawn(), ["a 1.0", "b 0.5", "c 0.0"]);
  assert.equal(tree!.root.findAll((node) => String(node.type) === "song")[0], old);
  await pass(90);
  assert.deepEqual(drawn(), ["b 1.0", "c 0.5"]);
  await pass(90);
  assert.deepEqual(drawn(), ["c 1.0"]);
});

test("out of sight or with Remove animations the change is there at once", async () => {
  await show("b", false);
  assert.deepEqual(drawn(), ["b 1.0"]);
  phone.scale = 0;
  await show("c");
  assert.deepEqual(drawn(), ["c 1.0"]);
});

test("a cover still to be loaded leaves the old one there, but not for ever", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  picture = true;
  loads = {};
  await show("b");
  await pass(300);
  assert.deepEqual(drawn(), ["a 1.0", "b 0.0"]);
  await act(async () => loads!["b"]!());
  await pass(180);
  assert.deepEqual(drawn(), ["b 1.0"]);
  await show("c");
  await act(async () => t.mock.timers.tick(400));
  await pass(180);
  assert.deepEqual(drawn(), ["c 1.0"], "one that never loads");
});
