import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { HomeArrangement } from "@wave/core";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ HomeEditorCard }] = await loadWithStubs<[typeof import("./HomeEditor.tsx")]>(
  [import.meta.resolve("./HomeEditor.tsx")],
  {
    ...nativeStubs(),
    "@/components/ArrangementEditor": stubModule('export const ArrangementEditor="editor";'),
  },
);
const original: HomeArrangement = {
  sections: ["most-played", "stats"],
  discoverRows: [],
};

test("manual moves and removals stay in the editor until Done", async () => {
  let tree!: ReactTestRenderer;
  const changes: HomeArrangement[] = [];
  await act(() => {
    tree = create(
      createElement(HomeEditorCard, { initial: original, done: (next) => changes.push(next) }),
    );
  });
  const editor = () => tree.root.findByType("editor" as never).props;
  assert.ok(!editor().hidden.includes("recently-played"));
  assert.ok(!editor().hidden.includes("recently-added"));
  assert.ok(!editor().hidden.includes("new-releases"));
  assert.ok(!editor().hidden.includes("made-for-you"));
  assert.ok(!editor().hidden.includes("from-your-library"));
  await act(() => editor().edit({ move: { from: 0, to: 1 } }));
  assert.deepEqual(editor().shown, ["stats", "most-played"]);
  await act(() => editor().edit({ remove: "most-played" }));
  assert.deepEqual(editor().shown, ["stats"]);
  assert.equal(changes.length, 0);
  await act(() => editor().onDone());
  assert.deepEqual(changes[0]?.sections, ["stats"]);
  await act(() => tree.unmount());
});
