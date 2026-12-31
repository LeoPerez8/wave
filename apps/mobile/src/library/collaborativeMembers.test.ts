/** The members line: where an accepted invite's picture lands, and the page that follows it. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const url = import.meta.resolve("./collaborativePlaylists.tsx");
const [{ CollaborativeMembers }] = await loadWithStubs<
  [typeof import("./collaborativePlaylists.tsx")]
>([url], {
  ...nativeStubs(),
  ...stubImports([url], /^(react|@wave\/core|@\/localisation\/localisation)$/, {
    "react-native": { View: '"view"' },
    "@/catalog/grid": { CELL: "8" },
    "@/catalog/MemberCircle": { MemberCircle: '"circle"' },
    "@/components/Text": { Text: '"text"' },
    "@/motion/motionDuration": { useReducedMotion: "() => false" },
    "@/motion/MotionSwap": { MotionSwap: "({ children }) => children" },
  }),
  "react-native-reanimated": stubModule(
    `export const LayoutAnimationConfig = ({ children }) => children; export default { View: "animated" };`,
  ),
});

type Members = ComponentProps<typeof CollaborativeMembers>["collaboration"]["members"];
const others = (count: number): Members =>
  ["Ana", "Bia", "Caio", "Davi"].slice(0, count).map((name, index) => ({
    accountId: name,
    name,
    photoUrl: null,
    joinedAt: index,
    owner: index === 0,
    self: false,
  }));
const you = (accountId: string): Members[number] => ({
  accountId,
  name: "Rui",
  photoUrl: null,
  joinedAt: 9,
  owner: false,
  self: true,
});

const draw = async (members: Members, landing?: boolean) => {
  const ref = { current: null };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      createElement(CollaborativeMembers, {
        collaboration: { members },
        ...(landing !== undefined && { you: { ref, away: landing, landing } }),
      }),
      { createNodeMock: ({ props }) => props },
    );
  });
  const all = (type: string) => tree.root.findAllByType(type as never);
  const drawn = {
    circles: all("circle").map(({ props }) => props["initial"] as string),
    names: all("text").map(({ props }) => props["children"] as string),
    /** The initial in the place the picture flies to. */
    lands: all("view")
      .filter(({ props }) => ref.current !== null && props === ref.current)
      .map((place) => place.findByType("circle" as never).props["initial"] as string),
    hidden: all("view").filter(({ props }) => props["style"]?.opacity === 0).length,
  };
  await act(async () => tree.unmount());
  return drawn;
};

for (const [name, count, circles] of [
  ["you as the only other member", 1, ["A", "R"]],
  ["several members", 2, ["A", "B", "R"]],
] as const)
  test(`with ${name}, you land on your own circle, which the page keeps`, async () => {
    const flying = await draw([...others(count), you("self")], true);
    assert.deepEqual(flying.circles, circles);
    assert.deepEqual(flying.lands, ["R"]);
    assert.equal(flying.hidden, 1);
    const landed = await draw([...others(count), you("self")], false);
    const page = await draw([...others(count), you("rui")]);
    assert.deepEqual(landed.circles, page.circles);
    assert.deepEqual(landed.names, page.names);
  });

for (const count of [3, 4])
  test(`with ${count} others you land over the last circle, and the page shows the same three`, async () => {
    const flying = await draw([...others(count), you("self")], true);
    assert.deepEqual(flying.circles, ["A", "B", "C", "R"]);
    assert.deepEqual(flying.lands, ["R"]);
    assert.equal(flying.hidden, 1, "only your place waits for the copy");
    const landed = await draw([...others(count), you("self")], false);
    const page = await draw([...others(count), you("rui")]);
    assert.deepEqual(landed.circles, ["A", "B", "C"]);
    assert.deepEqual(landed.circles, page.circles);
    assert.deepEqual(landed.names, page.names);
  });
