/**
 * Made for you (smart playlists, phase 1) on the canvas: Home's section, the pages of Just
 * arrived, Forgotten favorites and Never played, Just arrived's empty page and menu, Global top's
 * page (read, waiting for its first chart, offline; the chart is the canvas's stand-in,
 * `globalChartFixture.ts`, read as Home boots with YT Music on), the page of a smart playlist that
 * isn't here today, and Show in Playlists (Playlists' title card, its Smart playlists card with and
 * without YT Music, the shown ones at the top of Playlists). The snapshot's songs were added when
 * the owner's Library was, so the scenarios date some of them in the last 30 days, and star some
 * songs not played for months a year back, in the page's memory only (nothing reaches the
 * snapshot file).
 */
import { router } from "expo-router";

import { runPressedAt } from "@/motion/pressedRect";

import { LOADING_SCENARIO } from "./globalChartFixture";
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
 * Stars [count] songs with covers a year back, one per album, among those with no counted play in
 * the last 200 days: Forgotten favorites' songs, their last activity 6 months ago or more.
 */
const starForgotten = async (count: number): Promise<void> => {
  const { canvasDatabase } = await import("./canvasDatabase");
  const { exec } = canvasDatabase();
  const now = Date.now();
  exec(`INSERT INTO song_stars (song_id, added_at, changed_at, phone_id, deleted, pushed)
    SELECT song_id, ${now - 365 * DAY}, ${now - 365 * DAY}, (SELECT phone_id FROM phone), 0, 1
    FROM (
      SELECT f.song_id AS song_id FROM tracks AS t JOIN song_files AS f ON f.track_id = t.id
      WHERE t.artwork_hash IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM song_totals AS c WHERE c.song_id = f.song_id
          AND c.last_counted_at >= ${now - 200 * DAY})
      GROUP BY t.album_id ORDER BY t.album_id DESC LIMIT ${count}
    ) WHERE true
    ON CONFLICT (song_id) DO UPDATE SET added_at = excluded.added_at, deleted = 0`);
  const { publishLibraryChange } = await import("@/library/libraryChanges");
  publishLibraryChange({ kind: "favorites" });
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

/** Turns YT Music on and waits for the chart read Home or the page starts. */
const chartRead = async (): Promise<void> => {
  const { setYtMusicEnabled } = await import("@/settings/ytMusic");
  setYtMusicEnabled(true);
  await pause(1500);
};

/** Waits up to 5 s for [found] to find something on screen. */
const waitFor = async <T>(found: () => T | null | undefined): Promise<T> => {
  for (let tries = 0; tries < 50; tries++) {
    const value = found();
    if (value !== null && value !== undefined) return value;
    await pause(100);
  }
  throw new Error("Canvas scenario: what it opens from never showed");
};

const shown = (element: HTMLElement): boolean => {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight;
};

/** The on-screen element labelled [label] with [role]. */
const labelled = (role: string, label: string) =>
  waitFor(() =>
    [...document.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find(
      (element) => element.getAttribute("aria-label") === label && shown(element),
    ),
  );

/** Runs [open] as a press on [element] would, its rectangle the card's anchor. */
const pressedOn = (element: HTMLElement, open: () => void): void => {
  const { x, y, width, height } = element.getBoundingClientRect();
  runPressedAt({ left: x, top: y, right: x + width, bottom: y + height }, open);
};

/** Playlists' title, whose long press opens its title card. */
const playlistsTitle = () =>
  waitFor(() =>
    [...document.querySelectorAll<HTMLElement>('[role="heading"]')].find(
      (element) => element.textContent?.trim() === "Playlists" && shown(element),
    ),
  );

/** Shows [ids] in Playlists (`settings.smartPlaylistsShown`), as their switches would. */
const showInPlaylists = async (ids: readonly string[]): Promise<void> => {
  const { smartPlaylistsShown } = await import("@/madeForYou/smartPlaylistsShown");
  smartPlaylistsShown.set(ids);
  await pause(300);
};

const strings = async () =>
  (await import("@/localisation/localisation")).currentLocalisation().strings;

const scenario = (
  name: string,
  shows: string,
  open: () => Promise<void>,
  route = "/",
): UntargetedScenario => ({
  name,
  route,
  shows,
  target: null,
  // The release dates' one-time notice would cover the screen.
  open: () => releaseNoticeSaid().then(open),
});

export const MADE_FOR_YOU_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "made-for-you",
    "Home's Made for you: Forgotten favorites, Just arrived and Never played.",
    async () => {
      await dateArrivals(24);
      await starForgotten(18);
      await madeForYouFirst();
    },
  ),
  scenario(
    "smart-just-arrived",
    "Just arrived: added in the last 30 days, newest first, its ✦ line.",
    async () => {
      await dateArrivals(24);
      await openPage("just-arrived");
    },
  ),
  scenario(
    "smart-forgotten-favorites",
    "Forgotten favorites: favorites unplayed for 6 months or more, oldest first, its ✦ line.",
    async () => {
      await starForgotten(18);
      await openPage("forgotten-favorites");
    },
  ),
  scenario(
    "smart-never-played",
    "Never played: today's 50 never played songs, its ✦ line.",
    async () => {
      await openPage("never-played");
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
    "made-for-you-global-top",
    "Home's Made for you with Global top's card before Just arrived.",
    async () => {
      await dateArrivals(24);
      await chartRead();
      await madeForYouFirst();
    },
  ),
  scenario(
    "smart-global-top",
    "Global top: the chart's top 50 with their places (place 4 dropped), the Library's copies among them.",
    async () => {
      await chartRead();
      await openPage("global-top");
    },
  ),
  scenario(
    LOADING_SCENARIO,
    "Global top opened before its first chart read: the count line says it's getting the chart.",
    async () => {
      await chartRead();
      await openPage("global-top");
    },
  ),
  scenario(
    "smart-global-top-offline",
    "Global top offline: the kept chart, YouTube Music's songs greyed, the line saying 7 play.",
    async () => {
      await chartRead();
      const { setCanvasOnline } = await import("./canvasConnectivity");
      setCanvasOnline(false);
      await openPage("global-top");
    },
  ),
  scenario(
    "smart-page-menu",
    "Just arrived's ⋯: Play Next, Add to Queue, and Remove from Playlists as it's shown there.",
    async () => {
      await dateArrivals(24);
      await showInPlaylists(["just-arrived"]);
      await openPage("just-arrived");
      (await labelled("button", (await strings()).madeForYou.actions)).click();
    },
  ),
  scenario(
    "made-for-you-card-menu",
    "A long press on Just arrived's Home card: its menu, with Show in Playlists.",
    async () => {
      await dateArrivals(24);
      await showInPlaylists([]);
      await madeForYouFirst();
      const name = (await strings()).madeForYou.names.justArrived;
      const card = await waitFor(() =>
        [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
          (element) =>
            element.getAttribute("aria-label")?.startsWith(`${name}, `) && shown(element),
        ),
      );
      const { openSmartPlaylistActions } = await import("@/madeForYou/SmartPlaylistCards");
      pressedOn(card, () => openSmartPlaylistActions("just-arrived"));
    },
  ),
  scenario(
    "playlists-title-card-smart",
    "Playlists' title card: Show as, Sort by, then Smart playlists with how many are in Playlists.",
    async () => {
      await dateArrivals(24);
      await showInPlaylists(["just-arrived"]);
      const { playlistLayoutTitleLongPress } = await import("@/library/playlistLayout");
      pressedOn(await playlistsTitle(), playlistLayoutTitleLongPress.open);
    },
    "/playlists",
  ),
  scenario(
    "smart-playlists-card",
    "The Smart playlists card in the title card's place: its lead, a switch per smart playlist.",
    async () => {
      await dateArrivals(24);
      await showInPlaylists(["just-arrived"]);
      const { openSmartPlaylistsCard } = await import("@/madeForYou/SmartPlaylistCards");
      const title = (await playlistsTitle()).getBoundingClientRect();
      openSmartPlaylistsCard({
        left: title.left,
        top: title.top,
        right: title.right,
        bottom: title.bottom,
      });
    },
    "/playlists",
  ),
  scenario(
    "smart-playlists-card-no-yt",
    "The Smart playlists card with YT Music off: Global top's switch greyed, Needs YouTube Music.",
    async () => {
      await dateArrivals(24);
      await showInPlaylists(["just-arrived", "global-top"]);
      const { setYtMusicEnabled } = await import("@/settings/ytMusic");
      setYtMusicEnabled(false);
      await pause(600);
      const { openSmartPlaylistsCard } = await import("@/madeForYou/SmartPlaylistCards");
      const title = (await playlistsTitle()).getBoundingClientRect();
      openSmartPlaylistsCard({
        left: title.left,
        top: title.top,
        right: title.right,
        bottom: title.bottom,
      });
    },
    "/playlists",
  ),
  scenario(
    "playlists-smart-shown",
    "Playlists with Just arrived shown: first, ✦ before its count; an unknown id kept, not shown.",
    async () => {
      await dateArrivals(24);
      await showInPlaylists(["just-arrived", "mais-tocadas-do-ano"]);
    },
    "/playlists",
  ),
  scenario(
    "smart-gone",
    "A smart playlist that isn't here today, opened from an old link.",
    async () => {
      await openPage("throwback-9y");
    },
  ),
];
