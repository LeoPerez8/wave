import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ usePassedBy }, { listPassing }] = await loadWithStubs<
  [typeof import("./passedBy.ts"), typeof import("./spineScrub.ts")]
>([import.meta.resolve("./passedBy.ts"), import.meta.resolve("./spineScrub.ts")], nativeStubs());

test("rows a finger on the index passes by ask for no picture until the list stops", async () => {
  let tree!: ReactTestRenderer;
  let renders = 0;
  function Row({ name }: { name: string }) {
    const passed = usePassedBy(name);
    renders++;
    return createElement("cover", { of: passed ? undefined : name });
  }
  const mount = (name: string) => act(() => void (tree = create(createElement(Row, { name }))));
  const show = (name: string) => act(() => tree.update(createElement(Row, { name })));
  const pass = (passing: boolean) => act(() => listPassing.set(passing));
  const cover = () => tree.root.findByType("cover" as never).props.of as string | undefined;

  await mount("a");
  await show("b");
  assert.equal(cover(), "b", "a plain scroll loads as it goes");
  assert.equal(renders, 2);
  await pass(true);
  await pass(false);
  await pass(true);
  assert.equal(cover(), "b", "what is there stays");
  assert.equal(renders, 2, "and isn't rendered as a finger comes and goes");
  await show("c");
  assert.equal(cover(), undefined);
  await show("d");
  assert.equal(cover(), undefined);
  await pass(false);
  assert.equal(cover(), "d");
  await pass(true);
  assert.equal(cover(), "d");
  await act(() => tree.unmount());
  await mount("e");
  assert.equal(cover(), undefined, "nor does a row mounted meanwhile");
  await pass(false);
  assert.equal(cover(), "e");
  await act(() => tree.unmount());
});
