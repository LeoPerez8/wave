import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// Holding the mini player's song or a Play/Pause opens the playing song's menu with the
// long-press haptic, as a song row's hold does (story 37a): the mini player's holds open the full
// card, Now Playing's Play/Pause the card without the slots' actions (story 38d).

const SCOPE_KEY = "__waveHoldPlayingActions";
const calls: string[] = ((globalThis as unknown as Record<string, string[]>)[SCOPE_KEY] = []);
const shared = `globalThis.${SCOPE_KEY}`;

const [{ holdPlayingActions, holdPlayingActionsWithoutSlots }] = await loadWithStubs<
  [typeof import("./holdPlayingActions.ts")]
>([import.meta.resolve("./holdPlayingActions.ts")], {
  "expo-haptics": stubModule(`
      export const impactAsync = async (style) => { ${shared}.push("impact:" + style); };
      export const ImpactFeedbackStyle = { Light: "light" };
    `),
  "./ActionsMenu": stubModule(`
      export const openPlayingActions = (card) => { ${shared}.push("menu:" + card); };
    `),
});

test("a hold on the mini player gives the light long-press haptic, then opens the full card", () => {
  calls.length = 0;
  holdPlayingActions();
  assert.deepEqual(calls, ["impact:light", "menu:full"]);
});

test("a hold on Now Playing's Play/Pause opens the card without the slots' actions", () => {
  calls.length = 0;
  holdPlayingActionsWithoutSlots();
  assert.deepEqual(calls, ["impact:light", "menu:withoutSlots"]);
});
