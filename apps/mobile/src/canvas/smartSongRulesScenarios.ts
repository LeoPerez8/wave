/**
 * Release date, Duration, File quality and Plays in smart playlists' rules (#2820) on the canvas:
 * Forgotten favorites keeps rules on all four, as the owner would save them, over the made-up
 * Library of `smartRulesScenarios.ts` (songs of 2021, 256 kbps, three to five minutes, played
 * once). Its page shows the ✦ line naming them, the editor their rows, and each opens its value
 * card. Nothing reaches the snapshot file.
 */
import type { SmartRules } from "@wave/core";

import type { UntargetedScenario } from "./scenarios";
import {
  button,
  listened,
  openEditor,
  openPage,
  pause,
  scenario,
  strings,
} from "./smartRulesScenarios";

/** Forgotten favorites' rules with the four fields. */
const SONG_RULES: SmartRules = {
  match: "all",
  rules: [
    { field: "favorite", op: "is", value: null },
    { field: "released", op: "between", value: { from: 2015, to: 2024 } },
    { field: "duration", op: "moreThan", value: 3 },
    { field: "quality", op: "from", value: 256 },
    { field: "plays", op: "lessThan", value: { count: 3, window: "days90" } },
  ],
  limit: { count: 50, keep: "playedLongestAgo" },
};

/** Keeps [SONG_RULES] for Forgotten favorites, as the editor's Save would. */
const songRules = async (): Promise<void> => {
  await listened();
  const { saveSmartRules } = await import("@/madeForYou/smartRules");
  saveSmartRules("forgotten-favorites", SONG_RULES);
  await pause(300);
};

/** Opens the editor on those rules, then the value card of the row of [field]. */
const card = async (field: "released" | "duration" | "quality" | "plays"): Promise<void> => {
  await songRules();
  await openEditor("forgotten-favorites");
  const name = (await strings()).smartRules.fields[field];
  (await button(name, name)).click();
  await pause(400);
};

export const SMART_SONG_RULES_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "smart-rules-song-page",
    "Forgotten favorites by rules on all four: its ✦ line names release, length, quality and plays.",
    async () => {
      await songRules();
      await openPage("forgotten-favorites");
    },
  ),
  scenario(
    "smart-rules-song-editor",
    "The editor with Release date, Duration, File quality and Plays rows, and the live count.",
    async () => {
      await songRules();
      await openEditor("forgotten-favorites");
    },
  ),
  scenario(
    "smart-rules-song-add",
    "Add Rule: Release date, Duration, File quality and Plays no longer greyed.",
    async () => {
      await songRules();
      await openEditor("forgotten-favorites");
      (await button((await strings()).smartRules.addRule, "Add Rule")).click();
    },
  ),
  scenario(
    "smart-rules-released",
    "Release date's card: Before, After, Between chosen, From 2015 and To 2024, OK.",
    () => card("released"),
  ),
  scenario(
    "smart-rules-duration",
    "Duration's card: More than chosen, the minutes with 3 min chosen, OK.",
    () => card("duration"),
  ),
  scenario(
    "smart-rules-quality",
    "File quality's card: Lossless, Below, From chosen, the bitrates with 256 kbps chosen, OK.",
    () => card("quality"),
  ),
  scenario(
    "smart-rules-plays",
    "Plays' card: Fewer than chosen, Times with 3, Counted over with Last 90 days, OK.",
    () => card("plays"),
  ),
];
