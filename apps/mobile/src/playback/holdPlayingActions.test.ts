import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// Holding the mini player's song or a Play/Pause opens the playing song's menu with the
// long-press haptic, as a song row's hold does (story 37a).

const SCOPE_KEY = "__waveHoldPlayingActions";
const calls: string[] = ((globalThis as unknown as Record<string, string[]>)[SCOPE_KEY] = []);
const shared = `globalThis.${SCOPE_KEY}`;

const [{ holdPlayingActions }] = await loadWithStubs<[typeof import("./holdPlayingActions.ts")]>(
  [import.meta.resolve("./holdPlayingActions.ts")],
  {
    "expo-haptics": stubModule(`
      export const impactAsync = async (style) => { ${shared}.push("impact:" + style); };
      export const ImpactFeedbackStyle = { Light: "light" };
    `),
    "./ActionsMenu": stubModule(`
      export const openPlayingActions = () => { ${shared}.push("menu"); };
    `),
  },
);

test("a hold on the playing song gives the light long-press haptic, then opens its menu", () => {
  holdPlayingActions();
  assert.deepEqual(calls, ["impact:light", "menu"]);
});
