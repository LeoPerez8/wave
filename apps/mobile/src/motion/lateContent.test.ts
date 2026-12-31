import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ useLateContent }] = await loadWithStubs<[typeof import("./lateContent.ts")]>(
  [import.meta.resolve("./lateContent.ts")],
  { ...flightStubs },
);

let tree: ReactTestRenderer | undefined;
const Page = ({ ready }: { ready: boolean }) =>
  createElement("rows", { arrival: useLateContent(ready) } as object);
const show = (ready: boolean) =>
  act(async () => {
    if (tree) tree.update(createElement(Page, { ready }));
    else tree = create(createElement(Page, { ready }));
  });
const opacity = () =>
  tree!.root.find(({ type }) => (type as unknown) === "rows").props.arrival?.opacity.get();
const pass = (ms: number) =>
  act(async () => Array.from(phone.running.values()).forEach((tick) => tick(ms)));

beforeEach(() => {
  tree = undefined;
  phone.running.clear();
});

test("what a page had in its first frame never fades", async () => {
  await show(true);
  assert.equal(opacity(), undefined);
});

test("what comes late waits unseen in its place, then comes in once", async () => {
  await show(false);
  await pass(1000);
  assert.equal(opacity(), 0);
  await show(true);
  await pass(90);
  assert.ok(opacity() > 0 && opacity() < 1);
  await pass(200);
  assert.equal(opacity(), 1);
  await show(false);
  await show(true);
  assert.equal(opacity(), 1, "a read that comes again fades nothing");
});
