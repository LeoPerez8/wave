import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createElement, Suspense, type ReactNode } from "react";

// A frozen tab or stack screen is a Suspense boundary that never resolves (react-freeze). Once two
// of them had an update each, React's renderer retried them in turns for ever and kept the JS
// thread busy (#2751): committing one's retry forgot that the other was suspended.
// `patches/react-native@*.patch` keeps that. These tests run React Native's own renderer files,
// since those are what the patch changes; perf profiler builds load the profiling one
// (`metro.config.js`). Upstream fix: https://github.com/react/react/pull/38349. Once React Native
// ships a React with it, the patch can go.

const native = createRequire(createRequire(import.meta.url).resolve("react-native/package.json"));
const screens = createRequire(
  createRequire(import.meta.url).resolve("react-native-screens/package.json"),
);
const { Freeze } = screens("react-freeze") as {
  Freeze: (props: { freeze: boolean; children?: ReactNode }) => ReactNode;
};
const reactFolder = dirname(native.resolve("react/package.json"));
const Scheduler = native("scheduler") as {
  unstable_scheduleCallback: (...args: unknown[]) => unknown;
};

// The dev renderer is empty without it.
Object.assign(globalThis, { __DEV__: true });

/** React's tasks so far: a renderer at rest schedules none. */
let tasks = 0;

interface Renderer {
  render: (element: ReactNode, tag: number, callback: null, concurrentRoot: boolean) => void;
  stopSurface: (tag: number) => void;
}

type React = typeof import("react");

/**
 * React Native's renderer and its own build of React, over a native side that draws nothing:
 * these trees hold no views.
 */
const load = (build: "prod" | "profiling" | "dev"): { renderer: Renderer; React: React } => {
  const React = native(
    join(reactFolder, `cjs/react.${build === "dev" ? "development" : "production"}.js`),
  ) as React;
  const file = join(
    dirname(native.resolve("react-native/package.json")),
    `Libraries/Renderer/implementations/ReactFabric-${build}.js`,
  );
  const module = { exports: {} };
  const nothing = new Proxy({}, { get: () => () => ({}) });
  const modules: Record<string, unknown> = {
    react: React,
    scheduler: {
      ...Scheduler,
      unstable_scheduleCallback: (...args: unknown[]) => {
        tasks++;
        return Scheduler.unstable_scheduleCallback(...args);
      },
    },
    "react-native/setup-env": {},
    "react-native/react-private-interface": {
      fabricUIManager: nothing,
      ReactNativeViewConfigRegistry: nothing,
      ReactFiberErrorDialog: nothing,
      createPublicRootInstance: () => ({}),
    },
  };
  new Function("require", "module", "exports", readFileSync(file, "utf8"))(
    (id: string) => modules[id],
    module,
    module.exports,
  );
  return { renderer: module.exports as Renderer, React };
};

const store = () => {
  let value = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    bump: () => {
      value++;
      for (const listener of listeners) listener();
    },
  };
};
type Store = ReturnType<typeof store>;

/** Two stores that change one after the other, as playback's do: React renders between them. */
const playOn = async (first: Store, second: Store) => {
  first.bump();
  await Promise.resolve();
  await Promise.resolve();
  second.bump();
};

let tag = 1;
for (const build of ["prod", "profiling", "dev"] as const) {
  const { renderer, React } = load(build);

  /** What each reader last rendered, and how often it has. */
  const shown = new Map<string, number>();
  const renders = new Map<string, number>();
  const Reader = ({ name, from }: { name: string; from: Store }) => {
    const value = React.useSyncExternalStore(from.subscribe, from.get);
    shown.set(name, value);
    renders.set(name, (renders.get(name) ?? 0) + 1);
    return null;
  };

  test(`${build}: two frozen screens come to rest after each has an update`, async (t) => {
    const root = (tag += 10);
    t.after(() => renderer.stopSurface(root));
    const [home, library] = [store(), store()];
    const draw = (freeze: boolean) =>
      renderer.render(
        [
          createElement(
            Freeze,
            { key: "home", freeze },
            createElement(Reader, { name: "home", from: home }),
          ),
          createElement(
            Freeze,
            { key: "library", freeze },
            createElement(Reader, { name: "library", from: library }),
          ),
        ],
        root,
        null,
        true,
      );
    draw(false);
    await wait(50);
    draw(true);
    await wait(50);
    renders.clear();

    await playOn(home, library);
    await wait(100);
    const before = tasks;
    await wait(100);
    assert.equal(tasks - before, 0, "React still had work with nothing left to update");
    assert.deepEqual([...renders], [], "a frozen screen rendered");

    draw(false);
    await wait(50);
    assert.deepEqual([shown.get("home"), shown.get("library")], [1, 1]);
  });

  test(`${build}: a screen that was loading still shows beside a frozen one`, async (t) => {
    const root = (tag += 10);
    t.after(() => renderer.stopSurface(root));
    const [home, page] = [store(), store()];
    let load = (_: number) => {};
    const loading = new Promise<number>((resolve) => (load = resolve));
    const Page = () => {
      const loaded = React.use(loading);
      shown.set("page", loaded + React.useSyncExternalStore(page.subscribe, page.get));
      return null;
    };
    const Header = () => createElement(Reader, { name: "header", from: page });
    const draw = (freeze: boolean) =>
      renderer.render(
        [
          createElement(
            Freeze,
            { key: "home", freeze },
            createElement(Reader, { name: "home", from: home }),
          ),
          createElement(Suspense, { key: "page" }, createElement(Header), createElement(Page)),
        ],
        root,
        null,
        true,
      );
    draw(false);
    await wait(50);
    draw(true);
    await wait(50);
    await playOn(home, page);
    assert.equal(shown.has("page"), false);
    load(10);
    await wait(400);
    assert.equal(shown.get("page"), 11);
  });
}
