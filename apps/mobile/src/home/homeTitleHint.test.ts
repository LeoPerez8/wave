import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Home's waves flow on the first three opens on Home, cold or back from the background; a tab
// switch back to Home doesn't count, and opening Home's menu ends it (#1998, spec #1996).

// Wave's foreground changes, sent by the test.
const appState = stubModule(`
  export const changes = [];
  export const AppState = {
    currentState: "active",
    addEventListener: (_, listener) => { changes.push(listener); return { remove() {} }; },
  };
`);

const [hint, { changes }] = await loadWithStubs<
  [typeof import("./homeTitleHint.ts"), { changes: ((state: string) => void)[] }]
>([import.meta.resolve("./homeTitleHint.ts"), appState], {
  ...nativeStubs(),
  "react-native": appState,
  "react-native-worklets": stubModule(
    `export const scheduleOnRN = (run, ...args) => run(...args);`,
  ),
});

const foreground = (state: "active" | "background"): void => {
  for (const change of changes) change(state);
};

/** Each time Home shows and how, as Home hears it. */
const heard: string[] = [];
/** Whether each open Home heard played the flow. */
const played: boolean[] = [];
hint.onHomeShown((via) => {
  heard.push(via);
  played.push(hint.askHomeTitleHint(via, false));
});

test("a cold start on Home, tab switches and returns from the background", () => {
  hint.followTabForHomeTitleHint("index");
  hint.followTabForHomeTitleHint("library");
  hint.followTabForHomeTitleHint("index");
  // A screen pushed over Home, then back.
  hint.followTabForHomeTitleHint(null);
  hint.followTabForHomeTitleHint("index");
  foreground("background");
  foreground("active");
  assert.deepEqual(heard, ["launch", "tab", "tab", "resume"]);
  assert.deepEqual(played, [true, false, false, true]);
});

test("a return from the background on another tab isn't an open on Home", () => {
  heard.length = 0;
  hint.followTabForHomeTitleHint("search");
  foreground("background");
  foreground("active");
  hint.followTabForHomeTitleHint("index");
  assert.deepEqual(heard, ["tab"]);
});

test("the third open plays, then opening Home's menu ends it", () => {
  played.length = 0;
  foreground("background");
  foreground("active");
  hint.homeTitleMenuOpened();
  foreground("background");
  foreground("active");
  assert.deepEqual(played, [true, false]);
});

test("with animations removed, an open plays nothing", () => {
  assert.equal(hint.askHomeTitleHint("launch", true), false);
});
