import { madeUpPicture } from "./madeUpPicture";
import { replacePlays } from "./madeUpPlays";
import { releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";
import { typeInto } from "./typeInto";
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

/** The made-up song number [at] of SONGS, as YouTube Music gives one, but for its video. */
export const madeUpSong = (at: number) => {
  const [title, artists, explicit] = SONGS[at % SONGS.length]!;
  return {
    title,
    artists: [...artists],
    album: "Canvas",
    durationMs: 180_000,
    // Without one, the row asks YouTube for the thumbnail of a video that does not exist.
    artworkUrl: madeUpPicture(at),
    albumId: null,
    explicit,
  };
};

/** Replaces the canvas's plays with those of SONGS, newest first, and answers their ids. */
const madeUpPlays = (monthsBack = 0): Promise<number[]> =>
  replacePlays((recordPlay) => {
    const midnight = new Date().setHours(0, 0, 0, 0);
    const record = (at: number, startedAt: number): number =>
      recordPlay({ ...madeUpSong(at), videoId: `canvas-history-${at}` }, startedAt, 180_000);
    const ids = SONGS.map((_, at) =>
      record(at, midnight + (at < TODAY ? 17.7 : -6.7) * HOUR - at * 4 * 60_000),
    );
    // Older months, each with a few plays around its middle, but for the third back.
    for (let back = 1; back <= monthsBack; back++) {
      if (back === 3) continue;
      const middle = new Date(midnight);
      middle.setMonth(middle.getMonth() - back, 15);
      for (let play = 0; play < 4; play++) {
        const at = ids.length + back * 4 + play;
        recordPlay(
          {
            ...madeUpSong(at),
            // not UI text: made-up song metadata shown as a History row in the canvas scenario.
            title: `Earlier month ${back} track ${play}`,
            videoId: `canvas-history-month-${back}-${play}`,
          },
          middle.getTime() + (20 - play) * HOUR,
          180_000,
        );
      }
    }
    return ids;
  });

const history = (
  name: string,
  shows: string,
  open: (ids: readonly number[]) => Promise<void> = async () => {},
  monthsBack = 0,
): UntargetedScenario => ({
  name,
  route: "/settings/history",
  target: null,
  shows,
  open: async () => {
    await releaseNoticeSaid();
    const ids = await madeUpPlays(monthsBack);
    // What the page read before them is gone: what opens next acts on these plays.
    await waitForControl(
      () => (document.body.textContent?.includes(SONGS[0]![0]) === true ? true : null),
      name,
    );
    await open(ids);
  },
});

const searchHistory = async (empty: boolean) => {
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { findPlaceholder } = await import("@wave/core");
  const { language, strings } = currentLocalisation();
  const label = findPlaceholder("history", language);
  const field = await waitForControl(
    () => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`),
    "history-search",
  );
  typeInto(field, empty ? "Mars" : SONGS[0]![0]);
  await waitForControl(
    () =>
      empty
        ? document.body.textContent?.includes(strings.library.noMatch.history)
          ? true
          : null
        : document.querySelector(`[aria-label="${strings.listeningHistory.goToMoment}"]`),
    "history-search results",
  );
};

/** Follows the visible month selector back twice and forward to the starting month. */
const followMonthSelector = async (): Promise<void> => {
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { language, strings } = currentLocalisation();
  const { historyMonthTitle } = await import("@wave/core");
  const { previousMonth, nextMonth } = strings.listeningHistory;
  const monthHeading = (title: string) => {
    const heading = [...document.querySelectorAll<HTMLElement>('[role="heading"]')].find(
      (heading) => heading.textContent?.trim() === title,
    );
    const target = heading?.closest('[role="button"]')?.getBoundingClientRect();
    if (!heading || !target || target.height < 48) return null;
    const caption = heading.getBoundingClientRect();
    const center = caption.top + caption.height / 2;
    for (const label of [previousMonth, nextMonth]) {
      const arrow = document.querySelector(`[aria-label="${label}"]`)?.getBoundingClientRect();
      if (!arrow || Math.abs(center - (arrow.top + arrow.height / 2)) > 1) return null;
    }
    return heading;
  };
  const today = new Date();
  const title = (back: number) =>
    historyMonthTitle(
      new Date(today.getFullYear(), today.getMonth() - back, 1).getTime(),
      language,
    );
  await waitForControl(() => monthHeading(title(0)), "history-months selected month");
  const step = async (label: string, back: number) => {
    const arrow = await waitForControl(
      () => document.querySelector<HTMLElement>(`[aria-label="${label}"]`),
      `history-months ${label}`,
    );
    arrow.click();
    // On the first of a month, yesterday's plays come before the older month's fixtures.
    const track =
      back === 0
        ? SONGS[0]![0]
        : back === 1 && today.getDate() === 1
          ? SONGS[TODAY]![0]
          : `Earlier month ${back} track 0`;
    const expected = title(back);
    await waitForControl(
      () => (document.body.textContent?.includes(track) ? monthHeading(expected) : null),
      `history-months ${label} to ${expected}`,
    );
  };
  await step(previousMonth, 1);
  await step(previousMonth, 2);
  await step(nextMonth, 1);
  await step(nextMonth, 0);
};

/** Removes [ids] as the swipe and the selection bar do. */
const remove = async (ids: readonly number[]): Promise<void> => {
  const { removePlaysWithUndo } = await import("@/library/removedPlays");
  await removePlaysWithUndo(ids);
};

/** Listening History: removing plays (#2673) and its visible month selector (#3032). */
export const HISTORY_SCENARIOS: readonly UntargetedScenario[] = [
  history("history-plays", "Listening History's plays, ready for a pointer to swipe a row."),
  history("history-search", "A single matching play with Go to this moment.", () =>
    searchHistory(false),
  ),
  history("history-no-results", "Find in Listening History with no matching plays.", () =>
    searchHistory(true),
  ),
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
  history(
    "history-months",
    "The visible month selector moves back two months and returns to the starting month.",
    followMonthSelector,
    8,
  ),
];
