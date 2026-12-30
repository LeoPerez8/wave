import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

const phone = { reduced: false };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __gridMotion: phone });
const [{ DjGrid }] = await loadWithStubs<[typeof import("./DjGrid.tsx")]>(
  [import.meta.resolve("./DjGrid.tsx")],
  {
    ...nativeStubs(),
    "react-native-reanimated": stubModule(`
export * from "${countingReanimated}";
export {default} from "${countingReanimated}";
export const useReducedMotion=()=>globalThis.__gridMotion.reduced;
`),
    "@/components/StagedSections": stubModule(
      "export const StagedSections=({children})=>children;",
    ),
    "@/catalog/grid": stubModule("export const CELL=8;"),
  },
);
for (const reduced of [false, true])
  test(
    "DJ reveals the first group together, then only the next artists, reduced=" + reduced,
    () => {
      phone.reduced = reduced;
      const grid = (names: string[], loading = false) => {
        const props = {
          width: 360,
          estimate: 50,
          loading,
          accent: "#000",
          active: true,
          appended: new Set(["C", "D"]),
          opened: new Map(),
          children: names.length
            ? names.map((name) => createElement("artist", { key: name, name }))
            : createElement("skeleton"),
        };
        return createElement(DjGrid, props);
      };
      let tree!: ReactTestRenderer;
      act(() => {
        tree = create(grid([]));
      });
      try {
        const frames = () =>
          tree.root.findAll(
            (node) => node.type === ("view" as never) && typeof node.props.entering === "function",
          );
        act(() => tree.update(grid(["A", "B"])));
        const initial = tree.root.findAllByType("artist" as never);
        assert.equal(frames().length, reduced ? 0 : 1);
        const first = frames()[0];
        act(() => tree.update(grid(["A", "B"], true)));
        assert.equal(tree.root.findAllByType("activityIndicator" as never).length, 1);
        act(() => tree.update(grid(["A", "B", "C", "D"])));
        assert.equal(tree.root.findAllByType("activityIndicator" as never).length, 0);
        assert.equal(frames()[0], first);
        assert.deepEqual(
          tree.root.findAllByType("artist" as never).map((node) => initial.indexOf(node)),
          [0, 1, -1, -1],
        );
        assert.deepEqual(
          frames()
            .slice(1)
            .map((node) => node.findByType("artist" as never).props.name),
          reduced ? [] : ["C", "D"],
        );
      } finally {
        act(() => tree.unmount());
      }
    },
  );
