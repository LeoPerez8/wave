/**
 * Taking a song out of a smart playlist on the canvas (#2821): Forgotten favorites' page with
 * made-up favorites, ready for a pointer to swipe a row left (Remove / Tirar), the toast after one
 * leaves, the song's menu with Remove from This Playlist, the playlist's ⋯ with Removed from This
 * Playlist and its count, and that list, newest first, with its ⋯. The songs are made up and saved
 * into this page's database as a scan would save them, their stars a year back and no play, so
 * they render on an empty database too; nothing reaches the snapshot file.
 */
import type { IndexedTrack } from "@wave/client";
import { router } from "expo-router";

import { readLibrary } from "./libraryRead";
import type { UntargetedScenario } from "./scenarios";
import { releaseNoticeSaid } from "./screenScenarios";
import { waitForControl } from "./waitFor";

// not UI text: made-up artists and the songs' titles.
const ARTISTS = ["Lagoa Azul", "The Quiet Hours", "Maré Alta", "Paper Lanterns", "Velha Guarda"];
const TITLES = [
  "Água de Março à Noite",
  "Slow Morning",
  "Cidade Vazia",
  "Northern Lights",
  "Saudade em Fá",
  "Glass Houses",
  "Último Bonde",
  "Summer Rain",
  "Rio de Dentro",
  "Old Photographs",
  "Ventania",
  "Long Way Home",
  "Pedra e Mar",
  "Weekend Static",
  "Domingo Cedo",
  "Lighthouse",
];

const DAY = 24 * 60 * 60 * 1000;
const PLAYLIST = "forgotten-favorites";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Saves the made-up songs and stars each a year back, unplayed: Forgotten favorites' songs. Gives
 * their ids, in the playlist's order (the oldest star first, ties newest added).
 */
const seedFavorites = async (): Promise<readonly number[]> => {
  const { normalizeTrack } = await import("@wave/core");
  const { madeUpPicture } = await import("./madeUpPicture");
  const covers = ARTISTS.map((_, index) => ({
    hash: `canvas-taken-out-${index}`,
    path: madeUpPicture(index + 20),
    thumbPath: madeUpPicture(index + 20),
    palette: {},
  }));
  const tracks = TITLES.map((title, place): IndexedTrack => {
    const by = place % ARTISTS.length;
    return {
      ...normalizeTrack({
        path: `/storage/emulated/0/Music/Taken out/${place}.m4a`,
        title,
        artist: ARTISTS[by]!,
        album: `${ARTISTS[by]!} ao Vivo`,
        genre: "MPB",
        year: "2016",
        releaseDate: "2016-03-11",
        trackNumber: String(1 + Math.floor(place / ARTISTS.length)),
        durationMs: (170 + ((place * 41) % 120)) * 1000,
      }),
      sizeBytes: 4_000_000,
      modifiedAt: 1,
      sampleRate: 44_100,
      bitrateKbps: 256,
      artworkHash: covers[by]!.hash,
      hasLyrics: true,
      loudness: { trackGainDb: -6, trackPeak: 0.9, albumGainDb: -6, albumPeak: 0.9 },
      explicit: "clean",
    };
  });
  await readLibrary((store) => store.saveBatch(tracks, covers));
  await (await import("./madeUpLibrary")).madeUpArtistsLookedUp();
  const { canvasDatabase } = await import("./canvasDatabase");
  const { exec, row } = canvasDatabase();
  const yearAgo = Date.now() - 400 * DAY;
  exec(`UPDATE tracks SET added_at = ${yearAgo} WHERE path LIKE '%/Taken out/%'`);
  const ids: number[] = [];
  for (let place = 0; place < TITLES.length; place++) {
    const found = row("SELECT id FROM tracks WHERE path = ?", [
      `/storage/emulated/0/Music/Taken out/${place}.m4a`,
    ]);
    if (found === undefined) continue;
    const id = Number(found.id);
    ids.push(id);
    // One star a day, the first song's the oldest: the page lists them in this order.
    exec(`INSERT INTO song_stars (song_id, added_at, changed_at, phone_id, deleted, pushed)
      SELECT f.song_id, ${yearAgo + place * DAY}, ${yearAgo}, (SELECT phone_id FROM phone), 0, 1
      FROM song_files AS f WHERE f.track_id = ${id}
      ON CONFLICT (song_id) DO UPDATE SET added_at = excluded.added_at, deleted = 0`);
  }
  const { publishLibraryChange } = await import("@/library/libraryChanges");
  publishLibraryChange({ kind: "tracks" });
  publishLibraryChange({ kind: "favorites" });
  return ids;
};

/** Takes the songs [ids] out of Forgotten favorites, the first an hour ago, then a day apart. */
const takeOut = async (ids: readonly number[]): Promise<void> => {
  const keys = await readLibrary((store) => store.recordingKeys(ids));
  const { takenOutSettings } = await import("@/madeForYou/takenOut");
  const now = Date.now();
  takenOutSettings[PLAYLIST].set(
    ids.flatMap((id, place) => {
      const key = keys.get(id);
      return key === undefined ? [] : [{ key, at: now - 3600_000 - place * DAY }];
    }),
  );
  await pause(300);
};

/** The page's first song's title, once it shows. */
const pageShows = (title: string, who: string) =>
  waitForControl(() => (document.body.textContent?.includes(title) === true ? true : null), who);

const openPage = async (who: string): Promise<void> => {
  router.push(`/library/smart/${PLAYLIST}`);
  await pageShows(TITLES[0]!, who);
  await pause(400);
};

/** The on-screen element labelled [label] with [role]. */
const labelled = (role: string, label: string, who: string) =>
  waitForControl(
    () =>
      [...document.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find((element) => {
        const rect = element.getBoundingClientRect();
        return element.getAttribute("aria-label") === label && rect.width > 0 && rect.height > 0;
      }),
    who,
  );

/** Runs [open] as a press on [element] would, its rectangle the menu's anchor. */
const pressedOn = async (element: HTMLElement, open: () => void): Promise<void> => {
  const { runPressedAt } = await import("@/motion/pressedRect");
  const { x, y, width, height } = element.getBoundingClientRect();
  runPressedAt({ left: x, top: y, right: x + width, bottom: y + height }, open);
};

const strings = async () =>
  (await import("@/localisation/localisation")).currentLocalisation().strings;

/** The song row of [title] on screen. */
const rowOf = (title: string, who: string) =>
  waitForControl(
    () =>
      [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((element) =>
        element.getAttribute("aria-label")?.startsWith(title),
      ),
    who,
  );

const scenario = (
  name: string,
  shows: string,
  open: (ids: readonly number[]) => Promise<void>,
): UntargetedScenario => ({
  name,
  route: "/",
  shows,
  target: null,
  open: async () => {
    // The release dates' one-time notice would cover the screen.
    await releaseNoticeSaid();
    await open(await seedFavorites());
  },
});

export const SMART_TAKEN_OUT_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "smart-take-out",
    "Forgotten favorites of made-up songs, ready for a pointer to swipe a row left: Tirar.",
    () => openPage("smart-take-out"),
  ),
  scenario(
    "smart-take-out-toast",
    "A song just taken out of Forgotten favorites: its row gone, the toast naming it, Desfazer.",
    async (ids) => {
      await openPage("smart-take-out-toast");
      const [, second] = ids;
      if (second === undefined) return;
      const recordingKey = (await readLibrary((store) => store.recordingKeys([second]))).get(
        second,
      );
      const { takeOutOfSmartPlaylist } = await import("@/madeForYou/takeOutSongs");
      if (recordingKey !== undefined) await takeOutOfSmartPlaylist({ id: PLAYLIST, recordingKey });
      await pause(400);
    },
  ),
  scenario(
    "smart-take-out-song-menu",
    "A Forgotten favorites song's menu: Tirar desta playlist beside Não gostei.",
    async (ids) => {
      await openPage("smart-take-out-song-menu");
      const [first] = ids;
      if (first === undefined) return;
      const [song] = await readLibrary((store) => store.songsWithIds([first]));
      const recordingKey = (await readLibrary((store) => store.recordingKeys([first]))).get(first);
      if (song === undefined || recordingKey === undefined) return;
      const { openTrackActions } = await import("@/playback/ActionsMenu");
      await pressedOn(await rowOf(TITLES[0]!, "smart-take-out-song-menu"), () =>
        openTrackActions(song, { smartPlaylist: { id: PLAYLIST, recordingKey } }),
      );
    },
  ),
  scenario(
    "smart-take-out-menu",
    "Forgotten favorites' ⋯ with three songs taken out: Tiradas desta playlist and its count.",
    async (ids) => {
      await takeOut(ids.slice(3, 6));
      await openPage("smart-take-out-menu");
      (
        await labelled("button", (await strings()).madeForYou.actions, "smart-take-out-menu")
      ).click();
    },
  ),
  scenario(
    "smart-taken-out",
    "Tiradas desta playlist: three songs, newest first, each with Tirada em and the day.",
    async (ids) => {
      await takeOut(ids.slice(3, 6));
      const { openTakenOutSongs } = await import("@/madeForYou/routes");
      openTakenOutSongs(PLAYLIST);
      await pageShows(TITLES[3]!, "smart-taken-out");
    },
  ),
  scenario("smart-taken-out-menu", "Tiradas desta playlist's ⋯: Esvaziar lista.", async (ids) => {
    await takeOut(ids.slice(3, 6));
    const { openTakenOutSongs } = await import("@/madeForYou/routes");
    openTakenOutSongs(PLAYLIST);
    await pageShows(TITLES[3]!, "smart-taken-out-menu");
    const { madeForYou } = await strings();
    (await labelled("button", madeForYou.takenOut.actions, "smart-taken-out-menu")).click();
  }),
];
