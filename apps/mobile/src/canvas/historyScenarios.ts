import type { PlayEvent } from "@wave/core";

import { madeUpPicture } from "./madeUpPicture";
import { releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

const HOUR = 60 * 60 * 1000;

/** Made-up streamed songs: title, artists, explicit. Seven play today, the rest yesterday. */
const SONGS: readonly (readonly [string, readonly string[], boolean])[] = [
  ["Night Ferry", ["The Harbor Lights"], false],
  ["Paper Lanterns", ["Ana Moura Lins"], false],
  ["Second Window", ["Coast Radio"], true],
  ["Coisa de Domingo", ["Ana Moura Lins", "Trio Varanda"], false],
  ["Slow Elevator", ["Mirror Club"], false],
  ["Low Tide", ["The Harbor Lights", "Coast Radio"], true],
  ["Everything We Left on the Kitchen Table", ["Mirror Club"], false],
  ["Postcards", ["June Avenue"], false],
  ["Varanda", ["Trio Varanda"], false],
  ["Glass Garden", ["June Avenue", "Mirror Club"], false],
  ["Ultimo Trem", ["Ana Moura Lins"], false],
  ["Long Way North", ["Coast Radio"], false],
];
const TODAY = 7;

/**
 * Replaces the canvas's listening history (in memory; the snapshot file never changes) with the
 * plays of SONGS, newest first, and answers their ids. The canvas is signed out, so nothing goes
 * to a Wave account. Lookups go off first: genre classification searches Deezer and Apple for
 * every counted stream, and these songs don't exist.
 */
const madeUpPlays = async (): Promise<number[]> => {
  const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
  setLyricsAndGenreLookupsEnabled(false);
  const { recordPlay } = await import("@wave/client/db/playHistory");
  const { canvasDatabase } = await import("./canvasDatabase");
  const { readLibrary } = await import("./libraryRead");
  const { playHistoryChanged } = await import("@/playback/PlayHistory");
  const { db, exec } = canvasDatabase();
  exec("DELETE FROM play_events");
  const midnight = new Date().setHours(0, 0, 0, 0);
  const ids = SONGS.map(([title, artists, explicit], at) => {
    const videoId = `canvas-history-${at}`;
    const event: PlayEvent = {
      trackId: `yt:${videoId}`,
      context: null,
      startedAt: midnight + (at < TODAY ? 17.7 : -6.7) * HOUR - at * 4 * 60_000,
      listenedMs: 180_000,
      durationMs: 180_000,
      endReason: "completed",
      counted: true,
      source: "phone",
    };
    return recordPlay(db, event, false, {
      videoId,
      title,
      artists: [...artists],
      album: "Canvas",
      durationMs: 180_000,
      // Without one, the row asks YouTube for the thumbnail of a video that does not exist.
      artworkUrl: madeUpPicture(at),
      albumId: null,
      explicit,
    });
  });
  await readLibrary((store) => store.playsWrittenElsewhere);
  playHistoryChanged();
  return ids;
};

const history = (
  name: string,
  shows: string,
  open: (ids: readonly number[]) => Promise<void> = async () => {},
): UntargetedScenario => ({
  name,
  route: "/settings/history",
  target: null,
  shows,
  open: async () => {
    await releaseNoticeSaid();
    await open(await madeUpPlays());
  },
});

/** Removes [ids] as the swipe and the selection bar do. */
const remove = async (ids: readonly number[]): Promise<void> => {
  const { removePlaysWithUndo } = await import("@/library/removedPlays");
  await removePlaysWithUndo(ids);
};

/** Removing plays in Listening History (#2673). */
export const HISTORY_SCENARIOS: readonly UntargetedScenario[] = [
  history("history-plays", "Listening History's plays, ready for a pointer to swipe a row."),
  history("history-play-removed", "A play just removed: the toast with Undo.", (ids) =>
    remove(ids.slice(2, 3)),
  ),
  history(
    "history-plays-removed",
    "Today's plays removed together, their day heading with them: the toast with Undo.",
    (ids) => remove(ids.slice(0, TODAY)),
  ),
  history("history-selecting", "Three plays checked: the selection bar with Remove.", async () => {
    const select = await waitForControl(() => window.waveCanvasSelect, "history-selecting");
    select([0, 1, 3]);
  }),
];
