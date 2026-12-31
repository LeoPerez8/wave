import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

// The route's store hears of a pushed page in the commit that shows it, so a list following the
// page drew all its rows a second time before the page first moved (#3358).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const phone = {
  settings: {} as object,
  path: "/playlists",
  listeners: new Set<() => void>(),
  subscribe: (listener: () => void) => {
    phone.listeners.add(listener);
    return () => phone.listeners.delete(listener);
  },
};
Object.assign(globalThis, { rowDirectionsTest: phone });
const modules = [import.meta.resolve("./useRowDirections.ts")] as const;
const [{ useRowDirections }] = await loadWithStubs<[typeof import("./useRowDirections.ts")]>(
  modules,
  stubImports(modules, /^(react$|@wave\/)/, {
    "@/settings/swipeActions": { useSwipeSettings: "() => globalThis.rowDirectionsTest.settings" },
    "@/library/dislikes": { useDislikedSongs: "() => new Set()" },
    "@/library/routes": {
      useCurrentRoute: `(select) => {
        const phone = globalThis.rowDirectionsTest;
        const { useSyncExternalStore } = globalThis.rowDirectionsReact;
        return useSyncExternalStore(phone.subscribe, () => select({ pathname: phone.path, params: {} }));
      }`,
    },
  }),
);
Object.assign(globalThis, { rowDirectionsReact: await import("react") });

/** The page each render of a list knew it was on, as a pushed page commits. */
const heardOfPush = async (settings: object): Promise<string[]> => {
  phone.settings = settings;
  phone.path = "/playlists";
  const heard: string[] = [];
  function List() {
    heard.push(useRowDirections(true).here);
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(List));
  });
  await act(() => {
    phone.path = "/library/album/2";
    for (const listener of phone.listeners) listener();
  });
  await act(() => renderer?.unmount());
  return heard;
};

test("a list whose swipes don't depend on the page isn't drawn again as one opens", async () => {
  const swipes = { enabled: true, right: "addToQueue", left: "remove" };
  assert.equal((await heardOfPush(swipes)).length, 1);
});

test("a list with a Go to swipe follows the page showing", async () => {
  for (const goes of ["goToAlbum", "goToArtist"]) {
    const heard = await heardOfPush({ enabled: true, right: goes, left: "remove" });
    assert.deepEqual(heard, ["/playlists", "/library/album/2"], goes);
  }
});
