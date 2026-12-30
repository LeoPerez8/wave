import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const app = { item: null as object | null, path: "/", listeners: new Set<() => void>() };
Object.assign(globalThis, { __playerRoom: app });
const react = JSON.stringify(import.meta.resolve("react"));
const store = `
  import { useSyncExternalStore } from ${react};
  const app = globalThis.__playerRoom;
  const subscribe = (run) => { app.listeners.add(run); return () => app.listeners.delete(run); };
`;
const [{ usePlayerRoom, PlayerRoomRelease }] = await loadWithStubs<
  [typeof import("./playerRoom.tsx")]
>([import.meta.resolve("./playerRoom.tsx")], {
  ...nativeStubs(),
  "expo-router": stubModule(
    `${store} export const usePathname = () => useSyncExternalStore(subscribe, () => app.path);`,
  ),
  "@/playback/Player": stubModule(
    `${store} export const playbackState = { get: () => ({ item: app.item }), subscribe };`,
  ),
});

const drawn: boolean[] = [];
function List() {
  drawn.push(usePlayerRoom());
  return null;
}
const now = (next: { item?: object | null; path?: string }) =>
  act(() => {
    Object.assign(app, next);
    for (const run of app.listeners) run();
  });

test("a list keeps the room of a mini player that left until the next screen", async () => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement("view", null, createElement(List), createElement(PlayerRoomRelease)),
    );
  });
  assert.equal(drawn.at(-1), false);
  await now({ path: "/library" });
  await now({ item: {} });
  assert.equal(drawn.at(-1), true);
  const renders = drawn.length;
  await now({ item: null });
  assert.equal(drawn.length, renders, "the list under the reader isn't laid out again");
  // A song that comes back before then finds its room.
  await now({ item: {} });
  await now({ path: "/search" });
  assert.equal(drawn.at(-1), true);
  await now({ item: null });
  await now({ path: "/" });
  assert.equal(drawn.at(-1), false);
  await act(() => tree.unmount());
});
