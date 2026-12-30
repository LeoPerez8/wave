/**
 * Made for you (smart playlists, phase 1) on the canvas: Home's section, the pages of
 * Throwbacks' steps, New releases for you (loaded, loading, offline), Global top (read, waiting
 * for its first chart, offline; the chart is the canvas's stand-in, `globalChartFixture.ts`, read
 * as Home boots with YT Music on), Just arrived, Forgotten favorites and Never played, Just
 * arrived's empty page and menu, the page of a smart playlist that isn't here today, and Show in
 * Playlists (Playlists' title card, its Smart playlists card with and without YT Music, the shown
 * ones at the top of Playlists). The snapshot's songs were added when the owner's Library was, so
 * the scenarios date some of them in the last 30 days, star some songs not played for months a
 * year back, and play songs in some Throwbacks weeks, in the page's memory only (nothing reaches
 * the snapshot file); New releases for you's releases are made up from the
 * snapshot's albums.
 */
import type { SongRow } from "@wave/client";
import { followArtistKey, type FollowRelease, type ReleaseType } from "@wave/core";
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
 * Plays songs with covers, one per album, in the weeks of the Throwbacks steps [ids], 12 a week,
 * the first 9 times and each next one fewer, down to 1; every other counted play inside any
 * step's week goes first, so only these steps show.
 */
const playThrowbacks = async (ids: readonly string[]): Promise<void> => {
  const { canvasDatabase } = await import("./canvasDatabase");
  const { throwbackStepOf, throwbackWindow, throwbackWindows } = await import("@wave/core");
  const { exec } = canvasDatabase();
  const now = Date.now();
  for (const week of throwbackWindows(now, 0))
    exec(`DELETE FROM play_events WHERE counted = 1
      AND started_at >= ${week.start} AND started_at < ${week.end}`);
  ids.forEach((id, place) => {
    const step = throwbackStepOf(id);
    if (step === null) return;
    const week = throwbackWindow(now, step);
    exec(`WITH picks AS (
        SELECT id, row_number() OVER (ORDER BY id) - 1 AS place FROM (
          SELECT min(tracks.id) AS id FROM tracks
          WHERE artwork_hash IS NOT NULL GROUP BY album_id ORDER BY album_id
        ) WHERE id % 11 = ${(place * 4 + 1) % 11} LIMIT 12
      ),
      times(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM times WHERE n < 8)
      INSERT INTO play_events (track_id, started_at, listened_ms, duration_ms, end_reason,
        counted, source)
      SELECT picks.id, ${week.start + 2 * DAY} + picks.place * 3600000 + times.n * 60000,
        180000, 180000, 'completed', 1, 'phone'
      FROM picks JOIN times ON times.n < MAX(1, 9 - picks.place)`);
  });
  const { publishLibraryChange } = await import("@/library/libraryChanges");
  publishLibraryChange({ kind: "plays" });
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

/**
 * Records plays from Just arrived (a minute ago) and Never played (two minutes ago), as their
 * pages' Play would (the `smart` context), and puts Recently played first on Home, so its first
 * cards are the two smart playlists. The plays are of Just arrived's newest songs, in memory only.
 */
const playedFromSmart = async (): Promise<void> => {
  const { canvasDatabase } = await import("./canvasDatabase");
  const now = Date.now();
  canvasDatabase().exec(`INSERT INTO play_events
      (track_id, started_at, listened_ms, duration_ms, end_reason, counted, context_type, context_id)
    SELECT id, ${now} - place * 60000, 180000, 180000, 'completed', 1, 'smart',
      CASE place WHEN 1 THEN 'just-arrived' ELSE 'never-played' END
    FROM (
      SELECT id, row_number() OVER (ORDER BY added_at DESC, id) AS place FROM tracks
      WHERE artwork_hash IS NOT NULL ORDER BY added_at DESC, id LIMIT 2
    ) WHERE true`);
  const { publishLibraryChange } = await import("@/library/libraryChanges");
  publishLibraryChange({ kind: "plays" });
  const { currentHomeArrangement, setHomeArrangement } =
    await import("@/home/homeArrangementSetting");
  const arrangement = currentHomeArrangement();
  setHomeArrangement({
    ...arrangement,
    sections: ["recently-played", ...arrangement.sections.filter((id) => id !== "recently-played")],
  });
  await pause(1600);
};

/** The snapshot's album titled [title], with its songs (missing ones too); none on an empty one. */
const albumSongs = async (
  title: string,
): Promise<{ id: number; songs: readonly SongRow[] } | null> => {
  const { canvasDatabase } = await import("./canvasDatabase");
  const found = canvasDatabase().row("SELECT id FROM albums WHERE title = ? LIMIT 1", [title]);
  if (found === undefined) return null;
  const id = Number(found.id);
  const { appRuntime } = await import("@/library/runtime");
  const { LibraryStore } = await import("@/library/LibraryStore");
  const Effect = await import("effect/Effect");
  const album = await appRuntime.runPromise(
    Effect.flatMap(LibraryStore, (store) => store.getAlbum(id)),
  );
  return album === null ? null : { id, songs: album.tracks };
};

const pad = (value: number) => String(value).padStart(2, "0");

/** [ms]'s local day as Deezer dates a release: `2026-12-12`. */
const isoDay = (ms: number): string => {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** A made-up release [daysAgo] days back, of [artist]. */
const madeUpRelease = (
  key: string,
  artist: string,
  type: ReleaseType,
  daysAgo: number,
  title: string,
): FollowRelease => ({
  key,
  artistKey: followArtistKey(artist),
  title,
  type,
  releaseDate: isoDay(Date.now() - daysAgo * DAY),
  artworkUrl: null,
  explicit: false,
  browseId: null,
  videoIds: [],
  recordingKeys: [],
});

/** [release] matched on YT Music, its songs [songs]' titles and covers. */
const onYtMusic = (
  release: FollowRelease,
  artist: string,
  songs: readonly SongRow[],
): FollowRelease => ({
  ...release,
  browseId: `MPREb_${release.key}`,
  videoIds: songs.map((song) => `canvas${song.id}`),
  songs: songs.map((song) => ({
    videoId: `canvas${song.id}`,
    title: song.title,
    artists: [artist],
    durationMs: song.durationMs,
    artworkUrl: song.artworkPath ?? song.thumbPath,
  })),
});

/**
 * Keeps made-up releases as New releases for you's last lookup, YT Music on: an album, an EP and
 * a single streamed, a single whose song the album repeats (it shows once, under the album), and
 * an album the Library has, its songs given files in memory, which plays them.
 */
const keepMadeUpReleases = async (): Promise<void> => {
  const { setYtMusicEnabled } = await import("@/settings/ytMusic");
  setYtMusicEnabled(true);
  const { canvasDatabase } = await import("./canvasDatabase");
  canvasDatabase().exec(
    `UPDATE tracks SET path = '/canvas/new-release/' || id || '.flac'
     WHERE path IS NULL AND album_id IN (SELECT id FROM albums WHERE title = 'Sundowning')`,
  );
  const { publishLibraryChange } = await import("@/library/libraryChanges");
  publishLibraryChange({ kind: "tracks" });
  const [loom, sundowning, lagum, neighbourhood] = await Promise.all([
    albumSongs("LOOM"),
    albumSongs("Sundowning"),
    albumSongs("Depois do Fim"),
    albumSongs("Hard To Imagine The Neighbourhood Ever Changing"),
  ]);
  const releases: FollowRelease[] = [];
  if (loom !== null) {
    const artist = "Imagine Dragons";
    releases.push(
      onYtMusic(madeUpRelease("canvas:loom", artist, "album", 2, "LOOM"), artist, loom.songs),
      onYtMusic(
        madeUpRelease("canvas:loom-single", artist, "single", 15, loom.songs[0]!.title),
        artist,
        loom.songs.slice(0, 1),
      ),
    );
  }
  if (sundowning !== null)
    releases.push({
      ...madeUpRelease("canvas:sundowning", "Sleep Token", "album", 5, "Sundowning"),
      libraryAlbumId: sundowning.id,
    });
  if (lagum !== null)
    releases.push(
      onYtMusic(
        madeUpRelease("canvas:lagum", "Lagum", "ep", 9, "Depois do Fim"),
        "Lagum",
        lagum.songs.slice(0, 4),
      ),
    );
  if (neighbourhood !== null)
    releases.push(
      onYtMusic(
        madeUpRelease(
          "canvas:neighbourhood",
          "The Neighbourhood",
          "single",
          21,
          neighbourhood.songs[0]!.title,
        ),
        "The Neighbourhood",
        neighbourhood.songs.slice(0, 1),
      ),
    );
  const { keepReleasesForYou } = await import("@/madeForYou/releasesForYou");
  keepReleasesForYou({ ranAt: Date.now(), releases, hidden: [] });
  await pause(600);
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

/** Opens the Smart playlists card where Playlists' title card would be, anchored on the title. */
const openSmartPlaylistsCardAtTitle = async (): Promise<void> => {
  const { openSmartPlaylistsCard } = await import("@/madeForYou/SmartPlaylistCards");
  const title = (await playlistsTitle()).getBoundingClientRect();
  openSmartPlaylistsCard({
    left: title.left,
    top: title.top,
    right: title.right,
    bottom: title.bottom,
  });
};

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

/** Three Throwbacks steps, the most recent first. */
const THREE_STEPS = ["throwback-1m", "throwback-6m", "throwback-1y"];

export const MADE_FOR_YOU_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "made-for-you-throwbacks",
    "Home's Made for you with three Throwbacks steps first, each card titled with its step.",
    async () => {
      await playThrowbacks(THREE_STEPS);
      await dateArrivals(24);
      await starForgotten(18);
      await madeForYouFirst();
    },
  ),
  scenario(
    "smart-throwback",
    "Throwbacks · 1 year ago: what was played most that week, each song's plays (9×), its week.",
    async () => {
      await playThrowbacks(THREE_STEPS);
      await openPage("throwback-1y");
    },
  ),
  scenario(
    "smart-throwback-empty",
    "A Throwbacks step shown in Playlists with nothing played that week: why, with its days.",
    async () => {
      await playThrowbacks(THREE_STEPS);
      await showInPlaylists(["throwback-3m"]);
      await openPage("throwback-3m");
    },
  ),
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
    "home-your-playlists",
    "Home's Mixes and playlists with the release mixes and every personal playlist.",
    async () => {
      const { currentHomeArrangement, setHomeArrangement } =
        await import("@/home/homeArrangementSetting");
      const arrangement = currentHomeArrangement();
      setHomeArrangement({
        ...arrangement,
        sections: ["artist-mixes", ...arrangement.sections.filter((id) => id !== "artist-mixes")],
      });
      await keepMadeUpReleases();
    },
  ),
  scenario(
    "smart-releases",
    "New releases for you: a line before each release, newest first, the Library's album with its files.",
    async () => {
      await keepMadeUpReleases();
      await openPage("releases-for-you");
    },
  ),
  scenario(
    "smart-releases-loading",
    "New releases for you before its first lookup: the count line says it's looking, no skeleton.",
    async () => {
      const { holdReleasesForYou } = await import("@/madeForYou/releasesForYou");
      holdReleasesForYou();
      await openPage("releases-for-you");
    },
  ),
  scenario(
    "smart-releases-offline",
    "New releases for you offline: the kept list, its streams greyed, how many of the Library's play.",
    async () => {
      await keepMadeUpReleases();
      const { setCanvasOnline } = await import("./canvasConnectivity");
      setCanvasOnline(false);
      await openPage("releases-for-you");
    },
  ),
  scenario(
    "smart-releases-offline-none",
    "New releases for you offline with nothing kept: the usual no-connection message.",
    async () => {
      const { setCanvasOnline } = await import("./canvasConnectivity");
      setCanvasOnline(false);
      await openPage("releases-for-you");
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
      // An empty Library (the smoke test's) has no Just arrived card to press.
      const { canvasDatabase } = await import("./canvasDatabase");
      if (canvasDatabase().row("SELECT 1 FROM tracks LIMIT 1") === undefined) return;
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
      await openSmartPlaylistsCardAtTitle();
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
      await openSmartPlaylistsCardAtTitle();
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
    "recently-played-smart",
    "Home's Recently played after playing Just arrived and Never played: a card for each, first.",
    async () => {
      await dateArrivals(24);
      await playedFromSmart();
    },
  ),
  scenario(
    "smart-gone",
    "A smart playlist that isn't here today, opened from an old link.",
    async () => {
      await openPage("throwback-99y");
    },
  ),
];
