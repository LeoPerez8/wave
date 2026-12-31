import { libraryOpeningSlow } from "../log/slowLibraryReads.ts";

/** An opening shorter than this holds no frame long enough to say so. */
const SLOW_MS = 50;

/**
 * The Library opens inside whatever asks for it first (Home's first render, on a cold start), and
 * the JS block log puts the whole of it down to the section rendering then. So the opening times
 * its own steps, and a slow one writes them on one line of the app log. [now] is the clock.
 */
export const libraryOpening = (now: () => number, write: (line: string) => void) => {
  let last: number | null = null;
  let steps: { readonly name: string; ms: number }[] = [];
  const mark = (name: string) => {
    const at = now();
    const step = steps.find((each) => each.name === name);
    if (last !== null) {
      if (step === undefined) steps.push({ name, ms: at - last });
      else step.ms += at - last;
    }
    last = at;
  };
  return {
    /** The opening begins, or begins again (a new runtime). */
    begin: () => {
      last = now();
      steps = [];
    },
    /** What ran since the last mark was [name]. */
    mark,
    /** Waits for [wait] in the step [name]: the thread runs other work then, which isn't held. */
    givingUpThread: async (name: string, wait: () => Promise<void>) => {
      mark(name);
      await wait();
      last = now();
    },
    /** The opening is over. */
    end: () => {
      const total = steps.reduce((sum, step) => sum + step.ms, 0);
      if (total > SLOW_MS)
        // not UI text: the app log's line
        write(
          `The Library's opening held JS ${Math.round(total)} ms: ${steps
            .map((step) => `${step.name} ${Math.round(step.ms)}`)
            .join(", ")}`,
        );
      last = null;
      steps = [];
    },
  };
};

/** This app's opening: begun by its driver, ended by its store. */
export const opening = libraryOpening(() => performance.now(), libraryOpeningSlow);
