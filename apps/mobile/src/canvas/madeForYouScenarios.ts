/**
 * Made for you (smart playlists, phase 1) on the canvas: Home's section, each playlist's page, its
 * menu, Playlists' title card and its card of switches, the ones switched on at the top of
 * Playlists, and the loading, empty and offline pages. New releases for you and Global top read
 * the network on the phone; here they get what those lookups would keep, built from the
 * snapshot's own songs (their titles and covers, made-up video ids), so nothing is invented and
 * nothing reaches the snapshot file.
 */
import type { SongRow } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";
import { canvasDevice } from "@wave/core";
import { router } from "expo-router";

import type { NativeYtSong } from "@/native/waveYtMusic";

import { setCanvasOnline } from "./canvasConnectivity";
import { Storage } from "./kvStore";
import { readLibrary as read } from "./libraryRead";
import { getCanvasParams } from "./params";
import type { UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

const waitFor = <T>(found: () => T | null | undefined): Promise<T> =>
  waitForControl(found, "Made for you scenario");

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const DAY = 24 * 60 * 60 * 1000;

/** [song] as YouTube Music would list it, with a made-up video id. */
const ytSong = (song: SongRow): NativeYtSong => ({
  videoId: `canvas-smart-${song.id}`,
  title: song.title,
  artists: [song.artist],
  album: song.album,
  albumId: null,
  durationMs: song.durationMs,
  artworkUrl: artworkUri(song, "medium") ?? null,
  explicit: false,
});

/** A spread of the snapshot's songs with covers, one per album, not its first alphabetically. */
const spread = (songs: readonly SongRow[], count: number): SongRow[] => {
  const albums = new Map<number, SongRow>();
  for (const song of songs)
    if (song.artworkPath !== null && !albums.has(song.albumId)) albums.set(song.albumId, song);
  const all = [...albums.values()];
  const step = Math.max(1, Math.floor(all.length / count));
  return all.filter((_, index) => index % step === 0).slice(0, count);
};

/**
 * Keeps what the two lookups would: four releases from the last 30 days (an album in the Library,
 * a single and an EP that stream, another single), and a 50-song Global chart, every fifth song
 * a Library copy. [releases] null leaves New releases for you waiting for its first lookup.
 */
const keepLists = async ({
  releases = true,
  chart = true,
}: { releases?: boolean | "none"; chart?: boolean } = {}): Promise<void> => {
  const { keepMadeForYouLists } = await import("@/madeForYou/madeForYou");
  const { setYtMusicEnabled } = await import("@/settings/ytMusic");
  // Turning YT Music on starts release-date lookups; their first-time notice isn't this flow's.
  Storage.setItemSync("releaseDates.notice", "true");
  setYtMusicEnabled(true);
  const songs = await read((store) => store.listSongs);
  const picks = spread(songs, 60);
  const now = Date.now();
  const midnight = (days: number) => {
    const date = new Date(now - days * DAY);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  };
  const album = songs.filter((song) => song.albumId === picks[0]?.albumId).slice(0, 8);
  const stream = (from: number, count: number) =>
    picks
      .slice(from, from + count)
      .map((song) => ({ source: "stream" as const, song: ytSong(song) }));
  keepMadeForYouLists({
    ...(releases === false
      ? {}
      : {
          releases:
            releases === "none"
              ? []
              : [
                  {
                    key: "single-a",
                    type: "single" as const,
                    releasedAt: midnight(2),
                    songs: stream(1, 1),
                  },
                  {
                    key: "ep-b",
                    type: "ep" as const,
                    releasedAt: midnight(5),
                    songs: stream(2, 4),
                  },
                  {
                    key: "album-c",
                    type: "album" as const,
                    releasedAt: midnight(12),
                    songs: album.map((track) => ({ source: "library" as const, track })),
                  },
                  {
                    key: "single-d",
                    type: "single" as const,
                    releasedAt: midnight(21),
                    songs: stream(6, 1),
                  },
                ],
        }),
    ...(chart
      ? {
          chart: picks
            .slice(10, 60)
            .map((song, index) =>
              index % 5 === 2
                ? { source: "library" as const, track: song }
                : { source: "stream" as const, song: ytSong(song) },
            ),
        }
      : {}),
  });
};

/**
 * Scrolls Home's list until [title]'s section sits near the frame's top. Home doesn't scroll on
 * its own here: its scrolling element takes the offset, never the frame around it.
 */
const scrollToSection = async (title: string): Promise<void> => {
  const heading = await waitFor(() =>
    [...document.querySelectorAll<HTMLElement>('[role="heading"]')].find(
      (node) => node.textContent === title,
    ),
  );
  // Home's list is the tallest element that scrolls (docs/canvas.md › Running it).
  const list = [...document.querySelectorAll<HTMLElement>("div")]
    .filter((node) => node.scrollHeight > node.clientHeight + 1 && node.contains(heading))
    .sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
  if (list !== undefined)
    list.scrollTop += heading.getBoundingClientRect().top - list.getBoundingClientRect().top - 120;
  await pause(300);
};

/** Presses the element labelled [label] on screen. */
const press = async (label: string): Promise<void> => {
  const element = await waitFor(() =>
    [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((node) => {
      const rect = node.getBoundingClientRect();
      return (
        node.getAttribute("aria-label") === label &&
        rect.width > 0 &&
        rect.top >= 0 &&
        rect.top < canvasDevice(getCanvasParams().device).height
      );
    }),
  );
  element.click();
};

const strings = async () =>
  (await import("@/localisation/localisation")).currentLocalisation().strings;

/** Opens smart playlist [id]'s page after the lists are kept. */
const openPage = async (id: string): Promise<void> => {
  router.push({ pathname: "/library/smart/[id]", params: { id } });
  await pause(600);
};

/** Switches on [ids] in Playlists (`settings.smartPlaylistsShown`). */
const showInPlaylists = async (ids: readonly string[]): Promise<void> => {
  const { smartPlaylistsShown } = await import("@/madeForYou/madeForYou");
  smartPlaylistsShown.set(ids);
};

const scenario = (
  name: string,
  route: string,
  shows: string,
  open: () => Promise<void>,
): UntargetedScenario => ({ name, route, shows, target: null, open });

export const MADE_FOR_YOU_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "made-for-you",
    "/",
    "Home's Made for you with YT Music: Throwbacks' steps, the two online lists and the local ones.",
    async () => {
      await keepLists();
      await scrollToSection((await strings()).home.sections["made-for-you"]);
    },
  ),
  scenario(
    "made-for-you-no-yt",
    "/",
    "Home's Made for you with YT Music off: no Global top, no New releases for you.",
    async () => {
      const { setYtMusicEnabled } = await import("@/settings/ytMusic");
      setYtMusicEnabled(false);
      await scrollToSection((await strings()).home.sections["made-for-you"]);
    },
  ),
  scenario(
    "made-for-you-card-menu",
    "/",
    "A smart playlist's menu from a long press on its Home card: Play Next, Add to Queue, Show in Playlists.",
    async () => {
      await keepLists();
      await scrollToSection((await strings()).home.sections["made-for-you"]);
      // Home settles after the scroll; a card opened during it closes with the scroll.
      await pause(1500);
      await openMenuOf("never-played");
    },
  ),
  ...(
    [
      [
        "smart-throwback",
        "throwback-1y",
        "Throwbacks · 1 year ago: its week, each song's plays that week.",
      ],
      [
        "smart-releases",
        "releases-for-you",
        "New releases for you: a line over each release, streams among Library songs.",
      ],
      ["smart-global-top", "global-top", "Global top: chart places, Library copies among streams."],
      [
        "smart-forgotten",
        "forgotten-favorites",
        "Forgotten favorites: favorites unplayed for 6 months or more.",
      ],
      [
        "smart-just-arrived",
        "just-arrived",
        "Just arrived: added in the last 30 days, newest first.",
      ],
      ["smart-never-played", "never-played", "Never played: the day's 50."],
    ] as const
  ).map(([name, id, shows]) =>
    scenario(name, "/", shows, async () => {
      await keepLists();
      await openPage(id);
    }),
  ),
  scenario(
    "smart-page-menu",
    "/",
    "A smart playlist page's ⋯: Play Next, Add to Queue and Show in Playlists switched on.",
    async () => {
      await keepLists();
      await showInPlaylists(["never-played"]);
      await openPage("never-played");
      await press((await strings()).madeForYou.actions);
    },
  ),
  scenario(
    "smart-loading",
    "/",
    "New releases for you opened before its first lookup answered: the count line says so.",
    async () => {
      await keepLists({ releases: false });
      await openPage("releases-for-you");
    },
  ),
  scenario(
    "smart-empty",
    "/",
    "New releases for you switched on in Playlists with nothing released: the sentence why.",
    async () => {
      await keepLists({ releases: "none" });
      await showInPlaylists(["releases-for-you"]);
      await openPage("releases-for-you");
    },
  ),
  scenario(
    "smart-offline",
    "/",
    "New releases for you offline: the last list kept, its streams dimmed, the count line says what plays.",
    async () => {
      await keepLists();
      setCanvasOnline(false);
      await openPage("releases-for-you");
    },
  ),
  scenario(
    "playlists-title-card-smart",
    "/playlists",
    "Playlists' ⋯ card: Show as, Sort by, then Smart playlists with how many are in Playlists.",
    async () => {
      await keepLists();
      await showInPlaylists(["throwback-1y", "never-played"]);
      const { playlistLayoutTitleLongPress } = await import("@/library/playlistLayout");
      await press(playlistLayoutTitleLongPress.label);
    },
  ),
  scenario(
    "smart-playlists-card",
    "/playlists",
    "The smart playlists' card from Playlists' ⋯: a switch per playlist, two on.",
    async () => {
      await keepLists();
      await showInPlaylists(["throwback-1y", "never-played"]);
      const { openSmartPlaylistsCard } = await import("@/madeForYou/SmartPlaylistCards");
      const { playlistLayoutTitleLongPress } = await import("@/library/playlistLayout");
      const anchor = await anchorOf(playlistLayoutTitleLongPress.label);
      openSmartPlaylistsCard(anchor);
    },
  ),
  scenario(
    "smart-playlists-card-no-yt",
    "/playlists",
    "The same card with YT Music off: Global top faded, needing YouTube Music.",
    async () => {
      const { setYtMusicEnabled } = await import("@/settings/ytMusic");
      setYtMusicEnabled(false);
      await showInPlaylists(["never-played"]);
      const { openSmartPlaylistsCard } = await import("@/madeForYou/SmartPlaylistCards");
      const { playlistLayoutTitleLongPress } = await import("@/library/playlistLayout");
      openSmartPlaylistsCard(await anchorOf(playlistLayoutTitleLongPress.label));
    },
  ),
  scenario(
    "playlists-smart-shown",
    "/playlists",
    "Playlists with two smart playlists switched on: first, ✦ before their count.",
    async () => {
      await keepLists();
      await showInPlaylists(["just-arrived", "never-played"]);
    },
  ),
];

/** The on-screen rectangle of the control labelled [label], as an overlay's anchor. */
async function anchorOf(label: string) {
  const element = await waitFor(() =>
    [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
      (node) => node.getAttribute("aria-label") === label && node.getBoundingClientRect().width > 0,
    ),
  );
  const rect = element.getBoundingClientRect();
  return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
}

/** Opens the menu of Home's card for [id], as its long press does. */
async function openMenuOf(id: string): Promise<void> {
  const { currentMadeForYou } = await import("@/madeForYou/madeForYou");
  const { openSmartPlaylistActions } = await import("@/madeForYou/SmartPlaylistCards");
  const playlist = await waitFor(() => currentMadeForYou()?.find((list) => list.id === id));
  openSmartPlaylistActions(playlist);
}
