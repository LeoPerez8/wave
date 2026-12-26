import type { PlayEvent } from "@wave/core";

import { madeUpSong } from "./historyScenarios";
import type { UntargetedScenario } from "./scenarios";
import { releaseNoticeSaid } from "./screenScenarios";
import { waitForControl } from "./waitFor";

const DAY = 24 * 60 * 60 * 1000;

/** A made-up song's plays: how many days ago the [at]th was, and whether it was skipped, and when. */
interface MadeUpPlays {
  readonly plays: number;
  readonly daysAgo: (at: number) => number;
  readonly end?: (at: number) => "early" | "late" | "through";
}

const skippedOf = (skips: number, plays: number): MadeUpPlays => ({
  plays,
  daysAgo: (at) => 3 + at * 4,
  end: (at) => (at < skips ? "early" : "through"),
});
const finishedOf = (finished: number, plays: number): MadeUpPlays => ({
  plays,
  daysAgo: (at) => 1 + at,
  end: (at) => (at < finished ? "through" : "late"),
});
/** Skipped late now and then, so a song on the other lists isn't one always heard to the end. */
const sometimes = (at: number) => (at % 3 === 0 ? "late" : "through");
const inOneDay = (plays: number, day: number): MadeUpPlays => ({
  plays,
  daysAgo: (at) => day - at / 48,
  end: sometimes,
});
const longAgo = (plays: number, from: number, days: number): MadeUpPlays => ({
  plays,
  daysAgo: (at) => from - (at * days) / plays,
  end: sometimes,
});
const monthly = (months: number): MadeUpPlays => ({
  plays: months * 2,
  daysAgo: (at) => 1 + Math.floor(at / 2) * 30.5 + (at % 2),
  end: sometimes,
});

/** Every made-up song's plays, two or three songs to a list. */
const PLAYS: readonly MadeUpPlays[] = [
  skippedOf(9, 11),
  skippedOf(12, 17),
  skippedOf(7, 12),
  finishedOf(31, 31),
  finishedOf(58, 60),
  finishedOf(38, 40),
  inOneDay(14, 52),
  inOneDay(11, 80),
  longAgo(74, 240, 50),
  longAgo(46, 310, 25),
  monthly(12),
  monthly(11),
];

/** Replaces the canvas's plays (in memory) with PLAYS; the canvas is signed out, so none is sent. */
const playMadeUpSongs = async (): Promise<void> => {
  const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
  setLyricsAndGenreLookupsEnabled(false);
  const { recordPlay } = await import("@wave/client/db/playHistory");
  const { canvasDatabase } = await import("./canvasDatabase");
  const { readLibrary } = await import("./libraryRead");
  const { playHistoryChanged } = await import("@/playback/PlayHistory");
  const { db, exec } = canvasDatabase();
  exec("DELETE FROM play_events");
  // Noon, so a day's plays stay in it.
  const noon = new Date().setHours(12, 0, 0, 0);
  PLAYS.forEach(({ plays, daysAgo, end = () => "through" }, song) => {
    const videoId = `canvas-stats-${song}`;
    for (let at = 0; at < plays; at++) {
      const ended = end(at);
      const event: PlayEvent = {
        trackId: `yt:${videoId}`,
        context: null,
        startedAt: noon - daysAgo(at) * DAY,
        listenedMs: ended === "early" ? 5_000 : ended === "late" ? 90_000 : 180_000,
        durationMs: 180_000,
        endReason: ended === "through" ? "completed" : "skipped",
        counted: ended !== "early",
        source: "phone",
      };
      recordPlay(db, event, false, { ...madeUpSong(song), videoId });
    }
  });
  await readLibrary((store) => store.playsWrittenElsewhere);
  playHistoryChanged();
};

const statsSongs = (
  name: string,
  shows: string,
  open: () => Promise<void> = async () => {},
): UntargetedScenario => ({
  name,
  route: "/library/stats/song-lists",
  target: null,
  shows,
  open: async () => {
    await releaseNoticeSaid();
    await playMadeUpSongs();
    await waitForControl(
      () => (document.body.textContent?.includes(madeUpSong(0).title) === true ? true : null),
      name,
    );
    await open();
  },
});

/** Stats › Songs (#2908), over made-up plays. */
export const STATS_SONGS_SCENARIOS: readonly UntargetedScenario[] = [
  statsSongs("stats-songs", "Stats' Songs page with its five lists."),
  statsSongs(
    "stats-songs-disliked",
    "The first of Most skipped just disliked: its thumb filled and the toast with Undo.",
    async () => {
      const { currentLocalisation } = await import("@/localisation/localisation");
      const { dislike } = currentLocalisation().strings.itemActions.labels;
      const label = `${dislike}, ${madeUpSong(0).title}`;
      const button = await waitForControl(
        () => document.querySelector<HTMLElement>(`[aria-label="${label}"]`),
        "stats-songs-disliked",
      );
      button.click();
    },
  ),
];
