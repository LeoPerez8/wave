import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { HOME_TITLE_FLOW } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Home's waves flow on the first three opens on Home, cold or back from the background after a
// while away; a tab switch back to Home doesn't count, and opening Home's menu ends it (#1998,
// spec #1996). A play counts only when a flow starts.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const { delayMs, durationMs, resumeAfterMs } = HOME_TITLE_FLOW;

type Hint = typeof import("./homeTitleHint.ts");
type Flow = ReturnType<Hint["useHomeTitleFlow"]>;

/** What the stubs let a test drive: Wave's foreground, reduced motion and the flows asked for. */
interface Rig {
  readonly hint: Hint;
  /** Wave's foreground changes, as AppState sends them. */
  readonly foreground: (state: "active" | "background") => void;
  /** Each flow Reanimated was asked for: its completion, as Reanimated calls it. */
  readonly flows: ((finished: boolean) => void)[];
  /** The phase's writes, in order: a flow writes 0, then its target 1. */
  readonly writes: number[];
}

let loads = 0;

/** The hint's module loaded fresh: nothing stored, no tab shown yet. */
const load = async (): Promise<Rig> => {
  const n = ++loads;
  const appState = stubModule(`
    // ${n}
    export const changes = [];
    export const AppState = {
      currentState: "active",
      addEventListener: (_, listener) => { changes.push(listener); return { remove() {} }; },
    };
  `);
  const reanimated = stubModule(`
    // ${n}
    import { useState } from ${react};
    export const flows = [];
    export const writes = [];
    export const Easing = { bezier: () => (t) => t };
    export const useReducedMotion = () => globalThis.__waveReducedMotion === true;
    export const useSharedValue = (initial) => useState(() => {
      let value = initial;
      return { get: () => value, set: (next) => { writes.push(next); value = next; } };
    })[0];
    export const withTiming = (value, _config, done) => { flows.push(done); return value; };
  `);
  // Kept in memory, fresh for each load: nothing stored yet.
  const setting = stubModule(`
    // ${n}
    export const sameFields = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    export const persistedSetting = ({ read }) => {
      let value = read(null);
      return { get: () => value, set: (next) => { value = next; }, useValue: () => value };
    };
  `);
  const [hint, { changes }, { flows, writes }] = await loadWithStubs<
    [
      Hint,
      { changes: ((state: string) => void)[] },
      { flows: ((finished: boolean) => void)[]; writes: number[] },
    ]
  >([`${import.meta.resolve("./homeTitleHint.ts")}?${n}`, appState, reanimated], {
    ...nativeStubs(),
    "react-native": appState,
    "react-native-reanimated": reanimated,
    "@/lib/persistedSetting": setting,
    "react-native-worklets": stubModule(
      `export const scheduleOnRN = (run, ...args) => run(...args);`,
    ),
  });
  const foreground = (state: "active" | "background"): void => {
    act(() => {
      for (const change of changes) change(state);
    });
  };
  return { hint, foreground, flows, writes };
};

/** Home rendered with the hint's flow, and what it last gave the waves. */
const renderHome = (hint: Hint) => {
  const seen: { flow: Flow } = { flow: undefined };
  const Home = () => {
    seen.flow = hint.useHomeTitleFlow();
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(Home));
  });
  return { seen, unmount: () => act(() => renderer!.unmount()) };
};

const wait = (ms: number): void => {
  act(() => {
    mock.timers.tick(ms);
  });
};

const showTab = (hint: Hint, tab: Parameters<Hint["followTabForHomeTitleHint"]>[0]): void => {
  act(() => {
    hint.followTabForHomeTitleHint(tab);
  });
};

/** Away in the background for [ms], then back. */
const away = (rig: Rig, ms: number): void => {
  rig.foreground("background");
  wait(ms);
  rig.foreground("active");
};

/** The current flow runs to its end. */
const finish = (rig: Rig, finished = true): void => {
  wait(durationMs);
  act(() => rig.flows.at(-1)!(finished));
};

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  (globalThis as { __waveReducedMotion?: boolean }).__waveReducedMotion = false;
});
afterEach(() => mock.timers.reset());

test("a cold start on Home flows the waves once, a little after Home shows", async () => {
  const rig = await load();
  const { seen } = renderHome(rig.hint);
  showTab(rig.hint, "index");
  assert.equal(rig.flows.length, 0);
  assert.equal(seen.flow?.running, false, "the frames are drawn ahead while it waits");
  wait(delayMs);
  assert.equal(rig.flows.length, 1);
  assert.equal(seen.flow?.running, true);
  finish(rig);
  assert.equal(seen.flow, undefined, "back to the still logo");
});

test("tab switches back to Home don't flow; a return after a while away does", async () => {
  const rig = await load();
  renderHome(rig.hint);
  showTab(rig.hint, "index");
  wait(delayMs);
  finish(rig);
  showTab(rig.hint, "library");
  showTab(rig.hint, "index");
  // A screen pushed over Home, then back.
  showTab(rig.hint, null);
  showTab(rig.hint, "index");
  wait(delayMs);
  assert.equal(rig.flows.length, 1);
  away(rig, resumeAfterMs);
  wait(delayMs);
  assert.equal(rig.flows.length, 2);
});

test("coming back from a dialog, a picker or the share sheet isn't an open", async () => {
  const rig = await load();
  renderHome(rig.hint);
  showTab(rig.hint, "index");
  wait(delayMs);
  finish(rig);
  away(rig, 5_000);
  wait(delayMs);
  assert.equal(rig.flows.length, 1);
});

test("a cancelled flow still ends: the waves go back to the still logo", async () => {
  const rig = await load();
  const { seen } = renderHome(rig.hint);
  showTab(rig.hint, "index");
  wait(delayMs);
  act(() => rig.flows.at(-1)!(false));
  assert.equal(seen.flow, undefined);
});

test("only a flow that starts uses one of the three", async () => {
  const rig = await load();
  renderHome(rig.hint);
  // Left before the delay ends: no flow, nothing used.
  showTab(rig.hint, "index");
  showTab(rig.hint, "library");
  wait(delayMs);
  // Backgrounded before it ends: none either, even back on Home in time.
  away(rig, resumeAfterMs);
  showTab(rig.hint, "index");
  rig.foreground("background");
  wait(100);
  rig.foreground("active");
  wait(delayMs);
  assert.equal(rig.flows.length, 0);
  for (let open = 0; open < 4; open++) {
    away(rig, resumeAfterMs);
    wait(delayMs);
    finish(rig);
  }
  assert.equal(rig.flows.length, 3, "the three opens left all play");
});

test("leaving Home and coming back within the delay cancels the start", async () => {
  const rig = await load();
  renderHome(rig.hint);
  showTab(rig.hint, "index");
  wait(delayMs / 2);
  showTab(rig.hint, "library");
  showTab(rig.hint, "index");
  wait(delayMs);
  assert.equal(rig.flows.length, 0);
});

test("an open while a flow runs neither restarts it nor uses a play", async () => {
  const rig = await load();
  renderHome(rig.hint);
  showTab(rig.hint, "index");
  wait(delayMs);
  away(rig, resumeAfterMs);
  wait(delayMs);
  assert.equal(rig.flows.length, 1);
  finish(rig);
  for (let open = 0; open < 3; open++) {
    away(rig, resumeAfterMs);
    wait(delayMs);
    finish(rig);
  }
  assert.equal(rig.flows.length, 3);
});

test("opening Home's menu ends it for good", async () => {
  const rig = await load();
  renderHome(rig.hint);
  showTab(rig.hint, "index");
  act(() => rig.hint.homeTitleMenuOpened());
  wait(delayMs);
  away(rig, resumeAfterMs);
  wait(delayMs);
  assert.equal(rig.flows.length, 0);
});

test("with animations removed, nothing flows or counts", async () => {
  const rig = await load();
  (globalThis as { __waveReducedMotion?: boolean }).__waveReducedMotion = true;
  const { seen, unmount } = renderHome(rig.hint);
  showTab(rig.hint, "index");
  wait(delayMs);
  assert.equal(rig.flows.length, 0);
  assert.equal(seen.flow, undefined);
  unmount();
  (globalThis as { __waveReducedMotion?: boolean }).__waveReducedMotion = false;
  renderHome(rig.hint);
  for (let open = 0; open < 4; open++) {
    away(rig, resumeAfterMs);
    wait(delayMs);
    finish(rig);
  }
  assert.equal(rig.flows.length, 3);
});

test("an open before Home listens flows once Home does", async () => {
  const rig = await load();
  showTab(rig.hint, "index");
  renderHome(rig.hint);
  wait(delayMs);
  assert.equal(rig.flows.length, 1);
});

test("the canvas's held frame stays: no flow starts or counts while it's held", async () => {
  const rig = await load();
  const { seen } = renderHome(rig.hint);
  act(() => rig.hint.holdHomeTitleFlow(0.25));
  showTab(rig.hint, "index");
  wait(delayMs);
  assert.equal(rig.flows.length, 0);
  assert.equal(seen.flow?.running, true);
  assert.equal(seen.flow?.phase?.get(), 0.25);
  act(() => rig.hint.holdHomeTitleFlow(null));
  for (let open = 0; open < 3; open++) {
    away(rig, resumeAfterMs);
    wait(delayMs);
    finish(rig);
  }
  assert.equal(rig.flows.length, 3, "the held launch used none of the three");
});

test("a frame held while the waves flow stops the flow there", async () => {
  const rig = await load();
  const { seen } = renderHome(rig.hint);
  showTab(rig.hint, "index");
  wait(delayMs);
  act(() => rig.hint.holdHomeTitleFlow(0.25));
  // Writing the held phase cancels the flow, which ends unfinished.
  act(() => rig.flows.at(-1)!(false));
  assert.equal(seen.flow?.running, true);
  assert.equal(seen.flow?.phase?.get(), 0.25);
});
