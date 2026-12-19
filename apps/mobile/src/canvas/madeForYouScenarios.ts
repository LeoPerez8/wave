/**
 * Made for you (smart playlists, phase 1) on the canvas: Home's section, Just arrived's page, its
 * empty page and the page of a smart playlist that isn't here today. The snapshot's songs were
 * added when the owner's Library was, so the scenarios date some of them in the last 30 days, in
 * the page's memory only (nothing reaches the snapshot file).
 */
import { router } from "expo-router";

import type { UntargetedScenario } from "./scenarios";
import { releaseNoticeSaid } from "./screenScenarios";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const DAY = 24 * 60 * 60 * 1000;

/**
 * Dates [count] songs with covers, one per album and spread over the Library, in the last 30
 * days (the newest an hour ago, then a day apart); with [count] 0, every song a year back.
 */
const dateArrivals = async (count: number): Promise<void> => {
  const { canvasDatabase } = await import("./canvasDatabase");
  const { exec } = canvasDatabase();
  const now = Date.now();
  exec(`UPDATE tracks SET added_at = MIN(added_at, ${now - 365 * DAY})`);
  if (count > 0)
    exec(`WITH picks AS (
        SELECT id, row_number() OVER (ORDER BY id) AS place FROM (
          SELECT min(tracks.id) AS id FROM tracks
          WHERE artwork_hash IS NOT NULL GROUP BY album_id ORDER BY album_id
        ) WHERE id % 7 = 3 LIMIT ${count}
      )
      UPDATE tracks SET added_at = ${now - 3600_000} - (
        SELECT (place - 1) * ${DAY} FROM picks WHERE picks.id = tracks.id
      ) WHERE id IN (SELECT id FROM picks)`);
  const { publishLibraryChange } = await import("@/library/libraryChanges");
  publishLibraryChange({ kind: "tracks" });
  await pause(600);
};

/**
 * Puts Made for you first on Home, as Edit Home would: the web build doesn't bound Home's list, so
 * it can't scroll down to the section without moving the tab bar with it. On the phone it sits
 * right after In your orbit.
 */
const madeForYouFirst = async (): Promise<void> => {
  const { currentHomeArrangement, setHomeArrangement } =
    await import("@/home/homeArrangementSetting");
  const arrangement = currentHomeArrangement();
  setHomeArrangement({
    ...arrangement,
    sections: ["made-for-you", ...arrangement.sections.filter((id) => id !== "made-for-you")],
  });
  await pause(1000);
};

/** Opens the smart playlist page at [id]. */
const openPage = async (id: string): Promise<void> => {
  router.push(`/library/smart/${encodeURIComponent(id)}`);
  await pause(600);
};

const scenario = (name: string, shows: string, open: () => Promise<void>): UntargetedScenario => ({
  name,
  route: "/",
  shows,
  target: null,
  // The release dates' one-time notice would cover the screen.
  open: () => releaseNoticeSaid().then(open),
});

export const MADE_FOR_YOU_SCENARIOS: readonly UntargetedScenario[] = [
  scenario("made-for-you", "Home's Made for you: Just arrived's card.", async () => {
    await dateArrivals(24);
    await madeForYouFirst();
  }),
  scenario(
    "smart-just-arrived",
    "Just arrived: added in the last 30 days, newest first, its ✦ line.",
    async () => {
      await dateArrivals(24);
      await openPage("just-arrived");
    },
  ),
  scenario(
    "smart-empty",
    "Just arrived with nothing added in 30 days: no cover, the name, its line and why.",
    async () => {
      await dateArrivals(0);
      await openPage("just-arrived");
    },
  ),
  scenario(
    "smart-gone",
    "A smart playlist that isn't here today, opened from an old link.",
    async () => {
      await openPage("throwback-9y");
    },
  ),
];
