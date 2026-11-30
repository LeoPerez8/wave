import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prebuild, PrebuildState } from "@wave/core";

import { createPrebuilder } from "./prebuilder.ts";

/** A navigation the test moves: Home just settled, the default bar, nothing built ahead. */
const harness = () => {
  let state: PrebuildState | null = {
    front: "/",
    bar: ["index", "library", "search"],
    builtTabs: [],
    retain: 5,
    preloaded: [],
    open: ["(tabs)"],
  };
  const turns: (() => void)[] = [];
  const listeners = new Set<() => void>();
  const built: string[] = [];
  let applies = true;
  const prebuilder = createPrebuilder({
    state: () => state,
    turn: (run) => {
      turns.push(run);
      return () => {
        const at = turns.indexOf(run);
        if (at >= 0) turns.splice(at, 1);
      };
    },
    routeChanged: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    build: (step: Prebuild) => {
      built.push(step.kind === "tab" ? `tab ${step.tab}` : `push ${step.path}`);
      if (!applies || state === null) return;
      state =
        step.kind === "tab"
          ? { ...state, builtTabs: [...state.builtTabs, step.tab] }
          : {
              ...state,
              preloaded: [...state.preloaded.filter((r) => !step.drop.includes(r)), step.route],
            };
    },
  });
  return {
    prebuilder,
    built,
    turns,
    /** Runs the next quiet turn. */
    quiet: () => turns.shift()?.(),
    navigate: (change: Partial<PrebuildState>) => {
      if (state !== null) state = { ...state, ...change };
      for (const listener of listeners) listener();
    },
    notReady: () => {
      state = null;
    },
    ready: (next: PrebuildState) => {
      state = next;
    },
    ignoreBuilds: () => {
      applies = false;
    },
  };
};

test("the first step runs in its startup slot; each later one waits for a quiet turn", () => {
  const h = harness();
  h.prebuilder.start();
  assert.deepEqual(h.built, ["tab search"]);
  assert.equal(h.turns.length, 1);
  h.quiet();
  assert.deepEqual(h.built, ["tab search", "tab library"]);
  h.quiet();
  assert.deepEqual(h.built, ["tab search", "tab library", "push /settings"]);
  h.quiet();
  assert.equal(h.turns.length, 0, "nothing left: no turn asked");
});

test("a new screen in front asks again, one quiet turn at a time", () => {
  const h = harness();
  h.prebuilder.start();
  while (h.turns.length > 0) h.quiet();
  h.navigate({ front: "/settings", open: ["(tabs)", "settings/index"], preloaded: [] });
  assert.equal(h.built.length, 3, "nothing built between taps");
  h.navigate({ front: "/settings" });
  assert.equal(h.turns.length, 1, "one turn asked, however many changes");
  h.quiet();
  h.quiet();
  assert.deepEqual(h.built.slice(3), ["push /settings/appearance", "push /settings/playback"]);
});

test("a build that changed nothing isn't asked again on this screen", () => {
  const h = harness();
  h.ignoreBuilds();
  h.prebuilder.start();
  h.quiet();
  h.quiet();
  h.quiet();
  assert.deepEqual(h.built, ["tab search"]);
  assert.equal(h.turns.length, 0);
});

test("before navigation is ready nothing is built, and the next change asks again", () => {
  const h = harness();
  h.notReady();
  h.prebuilder.start();
  assert.deepEqual(h.built, []);
  h.ready({
    front: "/",
    bar: ["index", "search"],
    builtTabs: [],
    retain: 5,
    preloaded: [],
    open: ["(tabs)"],
  });
  h.navigate({});
  h.quiet();
  assert.deepEqual(h.built, ["tab search"]);
});

test("stopping cancels the turn asked and hears no more changes", () => {
  const h = harness();
  const stop = h.prebuilder.start();
  stop();
  assert.equal(h.turns.length, 0);
  h.navigate({ front: "/settings" });
  assert.equal(h.turns.length, 0);
});
