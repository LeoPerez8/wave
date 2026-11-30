import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, createElement, type ReactNode } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A push reads its href's state from the root's whole route config inside expo-router's
// navigation reducer, as the tabs read each tab's route; each read builds the route config
// again (#1486). The root layout remembers the read on the one linking object the router keeps,
// so a push's read and the tabs' share one memory (#1606), and each read is still its own state.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type State = { routes: { name: string; params?: Record<string, string> }[] };
type Linking = {
  config: object;
  getStateFromPath: (path: string, config?: object, segments?: string[]) => State | undefined;
};

const harness = {
  reads: [] as string[],
  RouterConfigContext: createContext<{ linking: Linking | undefined } | null>(null),
  LinkingContext: createContext<{ options: Linking | undefined }>({ options: undefined }),
};
Object.assign(globalThis, { __pathReadsTest: harness });
const t = "globalThis.__pathReadsTest";

const [{ useRememberedPathReads }] = await loadWithStubs<[typeof import("./pathReads.ts")]>(
  [import.meta.resolve("./pathReads.ts")],
  {
    "expo-router/build/global-state/routerConfigContext": stubModule(
      `export const RouterConfigContext = ${t}.RouterConfigContext;`,
    ),
    "expo-router/react-navigation": stubModule(
      `export const LinkingContext = ${t}.LinkingContext;`,
    ),
  },
);

/** The router's linking, reading a path's state anew each time, as expo-router's does. */
const routerLinking = (): Linking => ({
  config: { screens: {} },
  getStateFromPath: (path) => {
    harness.reads.push(path);
    return { routes: [{ name: path, params: { id: "3" } }] };
  },
});

function Root({ children }: { children?: ReactNode }) {
  useRememberedPathReads();
  return children ?? null;
}

const drawn = async (router: Linking, linking: Linking = router) => {
  harness.reads.length = 0;
  let renderer: ReturnType<typeof create> | undefined;
  const tree = () =>
    createElement(
      harness.RouterConfigContext.Provider,
      { value: { linking: router } },
      createElement(
        harness.LinkingContext.Provider,
        { value: { options: linking } },
        createElement(Root),
      ),
    );
  await act(() => {
    renderer = create(tree());
  });
  return {
    again: () => act(() => renderer!.update(tree())),
    close: () => act(() => renderer!.unmount()),
  };
};

test("a push's read of a path it read before isn't read from the router again", async () => {
  const linking = routerLinking();
  const root = await drawn(linking);
  try {
    // As `getNavigateAction` reads it, with the current route's segments.
    const first = linking.getStateFromPath("/library/album/3", linking.config, [
      "(tabs)",
      "library",
    ]);
    const again = linking.getStateFromPath("/library/album/3", linking.config, [
      "(tabs)",
      "library",
    ]);
    assert.deepEqual(harness.reads, ["/library/album/3"]);
    assert.deepEqual(again, first);
    assert.notEqual(again, first, "each read gets a state of its own");
  } finally {
    await root.close();
  }
});

test("the router's and the tabs' linking share one memory, and a render keeps it", async () => {
  const linking = routerLinking();
  const root = await drawn(linking);
  try {
    const read = linking.getStateFromPath;
    linking.getStateFromPath("/settings", linking.config, ["(tabs)", "index"]);
    await root.again();
    assert.equal(linking.getStateFromPath, read);
    linking.getStateFromPath("/settings", linking.config, ["(tabs)", "index"]);
    assert.deepEqual(harness.reads, ["/settings"]);
  } finally {
    await root.close();
  }
});

test("a tabs linking apart from the router's is remembered as well", async () => {
  const router = routerLinking();
  const tabs = routerLinking();
  const root = await drawn(router, tabs);
  try {
    router.getStateFromPath("/settings", router.config);
    router.getStateFromPath("/settings", router.config);
    tabs.getStateFromPath("/library", tabs.config);
    tabs.getStateFromPath("/library", tabs.config);
    assert.deepEqual(harness.reads, ["/settings", "/library"]);
  } finally {
    await root.close();
  }
});

test("a router whose linking lost its path read fails loudly in development", async () => {
  const broken = { config: {} } as unknown as Linking;
  const errors = console.error;
  console.error = () => {};
  try {
    await assert.rejects(drawn(broken, routerLinking()), /no longer holds getStateFromPath/);
  } finally {
    console.error = errors;
  }
});
