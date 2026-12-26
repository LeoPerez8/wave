import type { YtAlbumSong } from "@wave/core";

import { madeUpHistory } from "./madeUpHistory";
import { releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

const DAY = 24 * 60 * 60 * 1000;

/** The artists discovered: how many of their songs were heard, the first by its title, and when. */
const DISCOVERED = [
  { artist: "Kendrick Lamar", first: "Money Trees", songs: 41, days: 26, again: true },
  { artist: "Korn", first: "Got the Life", songs: 16, days: 20, again: true },
  { artist: "2Pac", first: "Changes", songs: 8, days: 12, again: true },
  { artist: "Ed Sheeran", first: "I See Fire", songs: 3, days: 24, again: false },
] as const;
/** Plays in the period of songs heard long before it. */
const KNOWN_PLAYS = 182;
const KNOWN_SONGS = 9;
/** Each context's counted plays, and how many of them were skipped. */
const SOURCES = [
  { kind: "magic", plays: 96, skipped: 22 },
  { kind: "songs", plays: 68, skipped: 30 },
  { kind: "playlist", plays: 35, skipped: 16 },
  { kind: "artist", plays: 30, skipped: 22 },
  { kind: "album", plays: 13, skipped: 9 },
  { kind: "search", plays: 11, skipped: 2 },
] as const;

const madeUpSong = (videoId: string, title: string, artist: string): YtAlbumSong => ({
  videoId,
  title,
  artists: [artist],
  album: null,
  albumId: null,
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
});

const knownSong = (at: number) => madeUpSong(`known-${at}`, `Known ${at}`, "Mirror Club");

/** The period's songs in the order they played, each with how many days ago. */
const heard = () => {
  const discovered = DISCOVERED.flatMap(({ artist, first, songs, days, again }) => {
    const song = (at: number) =>
      madeUpSong(`${artist}-${at}`, at === 0 ? first : `${artist} ${at}`, artist);
    // An artist who stayed goes on to today; one who didn't, for two days.
    const step = (again ? days : 2) / (songs + 1);
    return [
      ...Array.from({ length: songs }, (_, at) => ({ song: song(at), days: days - at * step })),
      ...(again ? [{ song: song(0), days: step }] : []),
    ];
  });
  const known = Array.from({ length: KNOWN_PLAYS }, (_, at) => ({
    song: knownSong(at % KNOWN_SONGS),
    days: 29 - (at * 28) / KNOWN_PLAYS,
  }));
  return [...discovered, ...known].sort((a, b) => b.days - a.days);
};

/** The canvas's history as a month whose figures are close to the approved picture's. */
const madeUpMonth = (short: boolean): Promise<void> =>
  madeUpHistory((write) => {
    const now = Date.now();
    const record = (song: YtAlbumSong, days: number, kind: string | null, skipped = false) =>
      write(
        {
          context: kind === null ? null : { kind, id: null },
          startedAt: Math.round(now - days * DAY),
          listenedMs: 60_000,
          durationMs: 180_000,
          endReason: skipped ? "skipped" : "completed",
          counted: true,
          source: "phone",
        },
        song,
      );
    for (let at = 0; at < KNOWN_SONGS; at++) record(knownSong(at), 200 + at, null);
    if (short) {
      record(knownSong(0), 2, null);
      return;
    }
    const contexts = SOURCES.flatMap(({ kind, plays, skipped }) =>
      Array.from({ length: plays }, (_, at) => ({ kind, skipped: at < skipped })),
    );
    heard().forEach(({ song, days }, at) => {
      const { kind, skipped } = contexts[at]!;
      record(song, days, kind, skipped);
    });
  });

const scenario = (
  name: string,
  shows: string,
  short: boolean,
  text: () => Promise<string>,
): UntargetedScenario => ({
  name,
  route: "/library/stats/discovery",
  target: null,
  shows,
  open: async () => {
    await releaseNoticeSaid();
    await madeUpMonth(short);
    const wanted = await text();
    await waitForControl(
      () => (document.body.textContent?.includes(wanted) === true ? true : null),
      name,
    );
  },
});

/** Stats' Discovery page (#2909). */
export const STATS_DISCOVERY_SCENARIOS: readonly UntargetedScenario[] = [
  scenario(
    "stats-discovery",
    "Stats' Discovery over a made-up month: new and known, artists discovered, sources.",
    false,
    async () => DISCOVERED[0].first,
  ),
  scenario(
    "stats-discovery-short",
    "Stats' Discovery with one play in the month: too little to say.",
    true,
    async () => {
      const { currentLocalisation } = await import("@/localisation/localisation");
      return currentLocalisation().strings.statsDiscovery.notEnough;
    },
  ),
];
