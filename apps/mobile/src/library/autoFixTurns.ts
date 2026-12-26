/**
 * When Wave's own batches of fixes run (docs/spec/automatic-fixes.md): one at a time, whether the
 * open app or Android's charging job (Wave closed) asks, and ended at once for a Fix Songs run
 * started by hand or when Android stops the job. Kept free of Expo so it runs under plain Node
 * tests.
 */
import { nextAutoFixMs, type AutoFixEnd } from "@wave/core";

export interface AutoFixTurnsDeps {
  /** One batch. Once [signal] aborts it gives up the song it is on, and ends. It never rejects. */
  readonly batch: (signal: AbortSignal) => Promise<AutoFixEnd>;
  /** Writes what a batch left waiting for a later write. */
  readonly save: () => Promise<void>;
  /** Tells Android's job its run is over, and when to run next (null: not until asked). */
  readonly jobDone: (nextMs: number | null) => void;
  /** Whether Wave is off the screen. */
  readonly away: () => boolean;
}

export const createAutoFixTurns = ({ batch, save, jobDone, away }: AutoFixTurnsDeps) => {
  let going: { readonly ended: Promise<AutoFixEnd>; readonly controller: AbortController } | null =
    null;
  let serving = false;

  const start = async (signal: AbortSignal): Promise<AutoFixEnd> => {
    const ended = await batch(signal);
    await save();
    going = null;
    return ended;
  };

  /** Runs a batch, or waits for the one going on; how it ended. */
  const run = (): Promise<AutoFixEnd> => {
    if (going === null) {
      const controller = new AbortController();
      going = { controller, ended: start(controller.signal) };
    }
    return going.ended;
  };

  /** Ends the batch going on, if any; resolves once it has. */
  const stop = async (): Promise<void> => {
    going?.controller.abort();
    await going?.ended;
  };

  return {
    run,
    stop,
    going: (): boolean => going !== null,
    /** Android's job runs: a batch, then the job is told. Asked again meanwhile, nothing changes. */
    serveJob: async (): Promise<void> => {
      if (serving) return;
      serving = true;
      const ended = await run();
      serving = false;
      jobDone(nextAutoFixMs(ended, true));
    },
    /** Android stops the job. With Wave on screen the batch doesn't need it, and goes on. */
    stopJob: (): void => {
      if (away()) void stop();
    },
  };
};
