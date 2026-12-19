/**
 * Made for you (smart playlists, phase 1) on the canvas: Home's section, the pages of New releases
 * for you (loaded, loading, offline), Just arrived, Forgotten favorites and Never played, Just
 * arrived's empty page and the page of a smart playlist that isn't here today. The snapshot's songs
 * were added when the owner's Library was, so the scenarios date some of them in the last 30 days,
 * and star some songs not played for months a year back, in the page's memory only (nothing
 * reaches the snapshot file); New releases for you's releases are made up from the snapshot's
 * albums.
 */
import type { SongRow } from "@wave/client";
import { followArtistKey, type FollowRelease, type ReleaseType } from "@wave/core";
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

/** [ms]'s local day as Deezer dates a release: `2026-12-12`. */
const isoDay = (ms: number): string => {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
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

const scenario = (name: string, shows: string, open: () => Promise<void>): UntargetedScenario => ({
  name,
  route: "/",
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
    "smart-gone",
    "A smart playlist that isn't here today, opened from an old link.",
    async () => {
      await openPage("throwback-9y");
    },
  ),
];
