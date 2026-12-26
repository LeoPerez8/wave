/**
 * A song's stats page (#2907): a made-up song played through the year, from its file and its
 * stream, and one with too few plays for the charts. The other songs of the ranking are the
 * snapshot's; the plays are made up and stay in the page's database.
 */
import type { PlayEvent } from "@wave/core";

import { readLibrary } from "./libraryRead";
import { madeUpSongsChanged, saveMadeUpSongs } from "./madeUpSongs";
import { releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";

const MINUTE = 60_000;
// not UI text: a made-up song, with the tags it carries.
const SONG = { title: "Amber Static", artist: "Cage of Elephants", album: "Loud Room" };
/** Plays in each of the last 12 months, this one last, and at each hour of the day. */
const MONTHS = [0, 0, 6, 14, 22, 31, 18, 12, 9, 11, 20, 21];
const HOURS = [2, 1, 0, 0, 0, 1, 6, 14, 18, 9, 6, 5, 8, 7, 6, 8, 9, 14, 19, 16, 11, 8, 5, 3];

/** The hours of the plays, one a play, in the proportions of HOURS. */
const hours = HOURS.flatMap((count, hour) => Array.from({ length: count }, () => hour));

/** Saves the made-up song, played [months] times a month, and opens its page. */
const openStats = async (months: readonly number[]): Promise<void> => {
  await releaseNoticeSaid();
  const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
  setLyricsAndGenreLookupsEnabled(false);
  await saveMadeUpSongs("Wave", [{ ...SONG, genre: "Rock", trackNumber: 1, durationMs: 215_000 }]);
  const { canvasDatabase } = await import("./canvasDatabase");
  const { db, exec, row } = canvasDatabase();
  const id = row("SELECT id FROM tracks WHERE title = ? AND path LIKE '%/Music/Wave/%'", [
    SONG.title,
  ])?.id;
  if (typeof id !== "number") throw new Error("Song stats scenario: its song was not saved");
  exec("DELETE FROM play_events");
  const { recordPlay } = await import("@wave/client/db/playHistory");
  const now = new Date();
  let played = 0;
  months.forEach((count, index) => {
    for (let play = 0; play < count; play++) {
      const back = months.length - 1 - index;
      // Six on the month's third day, the record; the rest spread over the month so far.
      const spread = back === 0 ? now.getDate() : 27;
      const day = back === 1 && play < 6 ? 3 : 1 + ((play * 5 + 7) % spread);
      const hour = hours[(played * 37) % hours.length]!;
      const start = new Date(now.getFullYear(), now.getMonth() - back, day, hour, play % 60);
      // This month's first play is today's.
      const startedAt =
        back === 0 && play === 0
          ? new Date(now).setHours(0, 0, 0, 0)
          : Math.min(start.getTime(), now.getTime());
      const skipped = played % 11 === 5;
      const event: PlayEvent = {
        trackId: String(id),
        context: null,
        startedAt,
        listenedMs: skipped ? MINUTE : 215_000,
        durationMs: 215_000,
        endReason: skipped ? "skipped" : "completed",
        counted: true,
        source: "phone",
      };
      recordPlay(db, event);
      played++;
    }
  });
  await readLibrary((store) => store.playsWrittenElsewhere);
  await madeUpSongsChanged();
  const { openSongStats } = await import("@/library/routes");
  openSongStats({ detailed: { trackId: id }, title: SONG.title, artist: SONG.artist });
};

export const SONG_STATS_SCENARIOS: readonly UntargetedScenario[] = [
  {
    name: "song-stats",
    shows: "A song's stats: its figures, plays by month, how often it is heard to the end, hours.",
    route: "/library/songs",
    target: null,
    open: () => openStats(MONTHS),
  },
  {
    name: "song-stats-few",
    shows: "The same for a song played three times: its figures alone.",
    route: "/library/songs",
    target: null,
    open: () => openStats([1, 2]),
  },
];
