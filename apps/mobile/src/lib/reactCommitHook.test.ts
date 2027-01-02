import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { test } from "node:test";
import { runInThisContext } from "node:vm";

// The polyfill must be in place before React's renderer loads, as Metro puts it (#1531).
const source = readFileSync(new URL("../../reactCommitHook.js", import.meta.url), "utf8");
const scope = globalThis as unknown as Record<string, unknown>;
scope.__DEV__ = false;
scope.IS_REACT_ACT_ENVIRONMENT = true;
runInThisContext(source);

type Listeners = { committed: ((root: unknown) => void) | null; effectsRan: (() => void) | null };
const listeners = scope.__waveReactCommits as Listeners;
const heard: string[] = [];
let lastRoot: unknown;
listeners.committed = (root) => {
  lastRoot = root;
  heard.push("committed");
};
listeners.effectsRan = () => heard.push("effects ran");

const { createElement, forwardRef, memo, useEffect, useState } = await import("react");
const { act, create } = await import("react-test-renderer");
const { renderedComponents } = await import("./renderedComponents.ts");

test("React's renderer tells the block log each time it commits and runs its effects", async () => {
  function Counter({ count }: { count: number }) {
    useEffect(() => {}, [count]);
    return createElement("text", null, String(count));
  }
  let root: ReturnType<typeof create> | undefined;
  await act(async () => {
    root = create(createElement(Counter, { count: 0 }));
  });
  assert.ok(heard.includes("committed"), heard.join(", "));
  assert.ok(heard.includes("effects ran"), heard.join(", "));
  heard.length = 0;
  await act(async () => root?.update(createElement(Counter, { count: 1 })));
  assert.deepEqual(heard, ["committed", "effects ran"]);
});

test("the root it passes names the components that rendered, and only those (#3390)", async () => {
  const changes = new EventTarget();
  const useValue = (name: string): number => {
    const [value, setValue] = useState(0);
    useEffect(() => {
      const listener = () => setValue((now) => now + 1);
      changes.addEventListener(name, listener);
      return () => changes.removeEventListener(name, listener);
    }, [name]);
    return value;
  };
  const Row = memo(function Row({ at }: { at: number }) {
    return createElement("text", null, String(at));
  });
  const Still = memo(() => createElement("text", null, "still"));
  function Chart() {
    const value = useValue("chart");
    return createElement("view", null, createElement(Row, { at: value }), createElement(Still));
  }
  const Styled = forwardRef(function Styled() {
    return createElement("view", null, createElement(Chart));
  });
  function Page() {
    const value = useValue("page");
    return createElement("view", null, createElement(Styled), createElement(Row, { at: value }));
  }
  await act(async () => {
    create(createElement(Page));
  });
  assert.equal(renderedComponents(lastRoot), "Page > Styled, Row");
  await act(async () => void changes.dispatchEvent(new Event("chart")));
  assert.equal(renderedComponents(lastRoot), "Chart > Row");
  await act(async () => void changes.dispatchEvent(new Event("page")));
  assert.equal(renderedComponents(lastRoot), "Page > Styled, Row");
  for (const odd of [null, undefined, {}, { current: null }, { current: { subtreeFlags: 1 } }])
    assert.equal(renderedComponents(odd), null);
});

test("the polyfill leaves a hook that is already there alone (React DevTools in debug builds)", () => {
  const before = scope.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  const ours = scope.__waveReactCommits;
  runInThisContext(source);
  assert.equal(scope.__REACT_DEVTOOLS_GLOBAL_HOOK__, before);
  assert.equal(scope.__waveReactCommits, ours);
});

test("Metro puts the polyfill before every module of a platform bundle", async () => {
  const { createRequire } = await import("node:module");
  const config = createRequire(import.meta.url)("../../metro.config.js") as {
    serializer: { getPolyfills: (options: { platform: string | null }) => string[] };
  };
  const polyfills = config.serializer.getPolyfills({ platform: "android" });
  // The path is this system's: Windows separates its folders with a backslash.
  assert.equal(basename(polyfills.at(-1) ?? ""), "reactCommitHook.js", polyfills.join("\n"));
});
