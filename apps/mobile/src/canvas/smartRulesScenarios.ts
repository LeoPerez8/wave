/**
 * Smart playlists' rules (phase 2, ticket #2817) on the canvas: Forgotten favorites' page with the
 * owner's rules (its ✦ line names them and opens the editor), its menu with Edit Rules and Restore
 * Original, the editor, its Add Rule card and the time card, Just arrived's time card with its
 * 30 days, and the limit card (#2818) with a limit, without one, and after one is chosen. An empty Library (the smoke test's, or a canvas with no snapshot) gets made-up songs
 * first, saved into the page's database as a scan would save them; on any Library some songs are
 * starred a year back and played months ago, in the page's memory only (nothing reaches the
 * snapshot file).
 */
import type { SmartRules } from "@wave/core";
import { router } from "expo-router";

import { readLibrary } from "./libraryRead";
import type { UntargetedScenario } from "./scenarios";
import { releaseNoticeSaid } from "./screenScenarios";
import { waitForControl } from "./waitFor";

export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const DAY = 24 * 60 * 60 * 1000;

// not UI text: made-up artists, albums and the words their songs' titles are made of.
const ARTISTS = [
  "Night Ferry",
  "Os Faróis",
  "The Neighbourly",
  "Polar Monkeys",
  "Luz de Março",
  "The Brass Keys",
];
const FIRST = ["Amber", "Borrowed", "Distant", "Glass", "Hollow", "Quiet", "Silver", "Winter"];
const SECOND = ["Avenue", "Harbor", "Lamp", "Marés", "River", "Tide"];

/** Saves 48 made-up songs with covers when the Library has fewer than 40: the smoke test's is empty. */
const madeUpSongs = async (): Promise<void> => {
  const { canvasDatabase } = await import("./canvasDatabase");
  const count = Number(canvasDatabase().row("SELECT count(*) AS n FROM tracks")?.n ?? 0);
  if (count >= 40) return;
  const { madeUpLibrary } = await import("./madeUpLibrary");
  const { covers, tracks } = madeUpLibrary({
    key: "canvas-rules",
    folder: "Rules",
    artists: ARTISTS,
    first: FIRST,
    second: SECOND,
    albums: 2,
    genre: "Indie",
    releaseDate: "2021-03-12",
    pictures: 3,
    seconds: (place) => 170 + ((place * 37) % 130),
    // With lyrics, as a looked-up song has them, so nothing asks the network for them.
    song: () => ({ hasLyrics: true, explicit: "clean" }),
  });
  await readLibrary((store) => store.saveBatch(tracks, covers));
  await (await import("./madeUpLibrary")).madeUpArtistsLookedUp();
};

/**
 * Stars 24 songs with covers a year back, one in two of them (by id) last played 4 to 8 months
 * ago and the rest 1 to 3 months ago, so Forgotten favorites' 3 months and Wave's own 6 differ;
 * every song is dated more than 30 days back but the newest 12, a day apart.
 */
export const listened = async (): Promise<void> => {
  await madeUpSongs();
  const { canvasDatabase } = await import("./canvasDatabase");
  const { exec } = canvasDatabase();
  const now = Date.now();
  exec(`UPDATE tracks SET added_at = MIN(added_at, ${now - 400 * DAY})`);
  exec(`WITH picks AS (
      SELECT id, row_number() OVER (ORDER BY id DESC) AS place FROM tracks
      WHERE artwork_hash IS NOT NULL ORDER BY id DESC LIMIT 12
    )
    UPDATE tracks SET added_at = ${now - 3600_000} - (
      SELECT (place - 1) * ${DAY} FROM picks WHERE picks.id = tracks.id
    ) WHERE id IN (SELECT id FROM picks)`);
  exec(`CREATE TEMP TABLE IF NOT EXISTS canvas_rules_picks AS
    SELECT f.song_id AS song_id, t.id AS track_id,
      row_number() OVER (ORDER BY t.id) AS place
    FROM tracks AS t JOIN song_files AS f ON f.track_id = t.id
    WHERE t.artwork_hash IS NOT NULL ORDER BY t.id LIMIT 24`);
  exec(`INSERT INTO song_stars (song_id, added_at, changed_at, phone_id, deleted, pushed)
    SELECT song_id, ${now - 365 * DAY}, ${now - 365 * DAY}, (SELECT phone_id FROM phone), 0, 1
    FROM canvas_rules_picks WHERE true
    ON CONFLICT (song_id) DO UPDATE SET added_at = excluded.added_at, deleted = 0`);
  exec(`DELETE FROM play_events WHERE song_id IN (SELECT song_id FROM canvas_rules_picks)`);
  exec(`INSERT INTO play_events (track_id, song_id, started_at, listened_ms, duration_ms,
      end_reason, counted, source)
    SELECT track_id, song_id,
      ${now} - (CASE place % 2 WHEN 0 THEN 120 + place * 6 ELSE 30 + place * 2 END) * ${DAY},
      180000, 180000, 'completed', 1, 'phone'
    FROM canvas_rules_picks WHERE true`);
  const { publishLibraryChange } = await import("@/library/libraryChanges");
  publishLibraryChange({ kind: "tracks" });
  publishLibraryChange({ kind: "favorites" });
  publishLibraryChange({ kind: "plays" });
  await pause(600);
};

/** Forgotten favorites' rules as the owner changed them: favorites unplayed for 3 months. */
const THREE_MONTHS: SmartRules = {
  match: "all",
  rules: [
    { field: "favorite", op: "is", value: null },
    { field: "lastPlayed", op: "moreThan", value: { count: 3, unit: "month" } },
  ],
  limit: { count: 50, keep: "playedLongestAgo" },
};

/** Keeps [rules] for Forgotten favorites, as the editor's Save would. */
const forgottenIn3Months = async (): Promise<void> => {
  const { saveSmartRules } = await import("@/madeForYou/smartRules");
  saveSmartRules("forgotten-favorites", THREE_MONTHS);
  await pause(300);
};

export const strings = async () =>
  (await import("@/localisation/localisation")).currentLocalisation().strings;

const shown = (element: HTMLElement): boolean => {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight;
};

/** The on-screen button whose label is [label], or starts with it. */
export const button = (label: string, what: string) =>
  waitForControl(
    () =>
      [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
        (element) =>
          element.getAttribute("aria-label")?.startsWith(label) === true && shown(element),
      ) ?? null,
    what,
  );

/** Opens the smart playlist page at [id]. */
export const openPage = async (id: string): Promise<void> => {
  router.push(`/library/smart/${encodeURIComponent(id)}`);
  await pause(800);
};

/** Opens [id]'s rules editor, as the page's ✦ line would, and waits for its live line. */
export const openEditor = async (id: "forgotten-favorites" | "just-arrived"): Promise<void> => {
  const { openSmartRules } = await import("@/madeForYou/routes");
  openSmartRules(id);
  await pause(1200);
};

/** The on-screen control of [role] that reads [label]: the limit card's rows and its OK. */
const reading = (role: "radio" | "button", label: string, what: string) =>
  waitForControl(
    () =>
      [...document.querySelectorAll<HTMLElement>(`[role="${role}"]`)].findLast(
        (element) => element.textContent?.trim() === label && shown(element),
      ) ?? null,
    what,
  );

/** Just arrived's rules as the owner changed them: every song added more than a week ago, no limit. */
const arrivedOverAWeek = async (): Promise<void> => {
  const { saveSmartRules } = await import("@/madeForYou/smartRules");
  saveSmartRules("just-arrived", {
    match: "all",
    rules: [{ field: "added", op: "moreThan", value: { count: 1, unit: "week" } }],
    limit: null,
  });
  await pause(300);
};

/** Opens the editor's limit card, as a tap on its Limit row would. */
const openLimit = async (): Promise<void> => {
  (await button((await strings()).smartRules.limit, "Limit")).click();
  await pause(400);
};

export const scenario = (
  name: string,
  shows: string,
  open: () => Promise<void>,
): UntargetedScenario => ({
  name,
  route: "/",
  shows,
  target: null,
  // The release dates' one-time notice would cover the screen.
  open: () => releaseNoticeSaid().then(open),
});

export const SMART_RULES_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "smart-rules-page",
    "Forgotten favorites by the owner's rules: its ✦ line names them, with a chevron to the editor.",
    async () => {
      await listened();
      await forgottenIn3Months();
      await openPage("forgotten-favorites");
    },
  ),
  scenario(
    "smart-rules-menu",
    "Forgotten favorites' ⋯ with the owner's rules: Edit Rules and Restore Original.",
    async () => {
      await listened();
      await forgottenIn3Months();
      await openPage("forgotten-favorites");
      (await button((await strings()).madeForYou.actions, "Smart rules menu")).click();
    },
  ),
  scenario(
    "smart-rules-editor",
    "The rules editor: All rules, Favorite and Last played more than 3 months, the limit, Now and Save.",
    async () => {
      await listened();
      await forgottenIn3Months();
      await openEditor("forgotten-favorites");
    },
  ),
  scenario(
    "smart-rules-add",
    "Add Rule over the editor: The song's fields greyed as coming soon, then Your listening's.",
    async () => {
      await listened();
      await forgottenIn3Months();
      await openEditor("forgotten-favorites");
      (await button((await strings()).smartRules.addRule, "Add Rule")).click();
    },
  ),
  scenario(
    "smart-rules-time",
    "Last played's time card: More than, In the last, Never played; 3 months chosen; OK.",
    async () => {
      await listened();
      await forgottenIn3Months();
      await openEditor("forgotten-favorites");
      (await button((await strings()).smartRules.fields.lastPlayed, "Last played")).click();
    },
  ),
  scenario(
    "smart-rules-time-30-days",
    "Just arrived's Date added card on Wave's own rules: In the last 30 days, among the periods.",
    async () => {
      await listened();
      await openEditor("just-arrived");
      (await button((await strings()).smartRules.fields.added, "Date added")).click();
    },
  ),
  scenario(
    "smart-rules-limit",
    "The limit card over Forgotten favorites' editor: 50 chosen, Keep the Played longest ago, OK.",
    async () => {
      await listened();
      await forgottenIn3Months();
      await openEditor("forgotten-favorites");
      await openLimit();
    },
  ),
  scenario(
    "smart-rules-no-limit",
    "Just arrived's limit card on Wave's own rules: No limit chosen, so nothing to keep.",
    async () => {
      await listened();
      await openEditor("just-arrived");
      await openLimit();
    },
  ),
  scenario(
    "smart-rules-limit-chosen",
    "Just arrived after 25 and Most played in the limit card: the row and the Now line follow.",
    async () => {
      await listened();
      await arrivedOverAWeek();
      await openEditor("just-arrived");
      await openLimit();
      const texts = (await strings()).smartRules;
      (await button(texts.limitCount(25), "25")).click();
      await pause(300);
      (await reading("radio", texts.keep.mostPlayed, "Most played")).click();
      await pause(300);
      (await reading("button", texts.ok, "OK")).click();
      await pause(800);
    },
  ),
];
