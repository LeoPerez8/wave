/**
 * A smart playlist's page while its list isn't simply there (ticket #2822), on the canvas:
 * Forgotten favorites just after a save (the old list faded, "Atualizando…"), empty by the
 * owner's rules (the sentence built from them and Edit Rules), with songs missing from the phone
 * (greyed, the count line saying how many), and with a newer Wave's rules (See Updates). The
 * Library is `smartRulesScenarios.ts`'s: made-up songs on an empty one, and on any Library some
 * songs starred a year back and played months ago, in the page's memory only.
 */
import type { SmartRules } from "@wave/core";

import type { UntargetedScenario } from "./scenarios";
import { listened, openPage, scenario } from "./smartRulesScenarios";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Forgotten favorites by the owner's rules: favorites unplayed for [months] months, 50 kept. */
const unplayedFor = (months: number): SmartRules => ({
  match: "all",
  rules: [
    { field: "favorite", op: "is", value: null },
    { field: "lastPlayed", op: "moreThan", value: { count: months, unit: "month" } },
  ],
  limit: { count: 50, keep: "playedLongestAgo" },
});

/** Keeps [rules] for Forgotten favorites, as the editor's Save would. */
const save = async (rules: SmartRules): Promise<void> => {
  const { saveSmartRules } = await import("@/madeForYou/smartRules");
  saveSmartRules("forgotten-favorites", rules);
  await pause(300);
};

const FAVORITE: SmartRules["rules"][number] = { field: "favorite", op: "is", value: null };

/** Last played never: with Favorite, no song here matches (every favorite was played). */
const NEVER_PLAYED: SmartRules["rules"][number] = { field: "lastPlayed", op: "never", value: null };

/**
 * Takes the files of the 3 Forgotten favorites played longest ago off the phone: they become
 * missing songs, at the top of the list.
 */
const missingFiles = async (): Promise<void> => {
  const { canvasDatabase } = await import("./canvasDatabase");
  canvasDatabase().exec(`UPDATE tracks SET path = NULL
    WHERE id IN (SELECT track_id FROM canvas_rules_picks WHERE place % 2 = 0 AND place >= 20)`);
  const { publishLibraryChange } = await import("@/library/libraryChanges");
  publishLibraryChange({ kind: "tracks" });
  await pause(600);
};

/** Rules a newer Wave saved on another phone, with a field this Wave doesn't know. */
// not UI text: a stored rule set
const NEWER = JSON.stringify({
  version: 1,
  match: "all",
  rules: [
    { field: "favorite", op: "is", value: null },
    { field: "mood", op: "is", value: ["calm"] },
  ],
  limit: { count: 50, keep: "playedLongestAgo" },
});

/** Forgotten favorites' rules as another phone's newer Wave synced them. */
const newerRules = async (): Promise<void> => {
  const { smartRulesSetting } = await import("@wave/core");
  await import("@/madeForYou/smartRules");
  const { applySyncedSetting } = await import("@/lib/persistedSetting");
  applySyncedSetting(smartRulesSetting("forgotten-favorites"), NEWER);
  await pause(300);
};

export const SMART_PAGE_STATES_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "smart-rules-updating",
    "Forgotten favorites just after a save: the old list stays faded, the count line says Updating….",
    async () => {
      await listened();
      await save(unplayedFor(3));
      await openPage("forgotten-favorites");
      const { holdMadeForYouRows } = await import("@/madeForYou/madeForYou");
      holdMadeForYouRows();
      await save(unplayedFor(1));
    },
  ),
  scenario(
    "smart-rules-empty",
    "Forgotten favorites empty by the owner's rules: no cover, the sentence from its rules, Edit Rules.",
    async () => {
      await listened();
      await save({ ...unplayedFor(3), rules: [FAVORITE, NEVER_PLAYED] });
      await openPage("forgotten-favorites");
    },
  ),
  scenario(
    "smart-rules-missing",
    "Forgotten favorites with 3 songs missing from the phone: greyed, the count line says so.",
    async () => {
      await listened();
      await missingFiles();
      await save(unplayedFor(3));
      await openPage("forgotten-favorites");
    },
  ),
  scenario(
    "smart-rules-newer",
    "Forgotten favorites with a newer Wave's rules: it says so, to update Wave, and See Updates.",
    async () => {
      await listened();
      await newerRules();
      await openPage("forgotten-favorites");
    },
  ),
];
