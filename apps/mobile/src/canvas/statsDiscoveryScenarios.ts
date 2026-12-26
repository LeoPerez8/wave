import type { PlayEvent, YtAlbumSong } from "@wave/core";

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
    song: madeUpSong(`known-${at % 9}`, `Known ${at % 9}`, "Mirror Club"),
    days: 29 - (at * 28) / KNOWN_PLAYS,
  }));
  return [...discovered, ...known].sort((a, b) => b.days - a.days);
};

/**
 * Replaces the canvas's listening history (in memory; the snapshot file never changes) with a
 * month whose figures are close to the approved picture's. Lookups go off first: genre
 * classification searches Deezer and Apple for every counted stream.
 */
const madeUpMonth = async (short: boolean): Promise<void> => {
  const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
  setLyricsAndGenreLookupsEnabled(false);
  const { recordPlay } = await import("@wave/client/db/playHistory");
  const { canvasDatabase } = await import("./canvasDatabase");
  const { readLibrary } = await import("./libraryRead");
  const { playHistoryChanged } = await import("@/playback/PlayHistory");
  const { db, exec } = canvasDatabase();
  exec("DELETE FROM play_events");
  const now = Date.now();
  const record = (
    song: YtAlbumSong,
    days: number,
    context: PlayEvent["context"],
    skipped: boolean,
  ): number =>
    recordPlay(
      db,
      {
        trackId: `yt:${song.videoId}`,
        context,
        startedAt: Math.round(now - days * DAY),
        listenedMs: 60_000,
        durationMs: 180_000,
        endReason: skipped ? "skipped" : "completed",
        counted: true,
        source: "phone",
      },
      false,
      song,
    );
  for (let at = 0; at < 9; at++)
    record(madeUpSong(`known-${at}`, `Known ${at}`, "Mirror Club"), 200 + at, null, false);
  if (short) record(madeUpSong("known-0", "Known 0", "Mirror Club"), 2, null, false);
  else {
    const plays = heard();
    const contexts = SOURCES.flatMap(({ kind, plays: count, skipped }) =>
      Array.from({ length: count }, (_, at) => ({ kind, skipped: at < skipped })),
    );
    plays.forEach(({ song, days }, at) => {
      const { kind, skipped } = contexts[at]!;
      record(song, days, { kind, id: null }, skipped);
    });
  }
  exec("UPDATE play_events SET ongoing = 0");
  await readLibrary((store) => store.playsWrittenElsewhere);
  playHistoryChanged();
};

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
