import { makeExternalStore } from "@wave/client/externalStore";
import { currentEntry, type QueueState } from "@wave/core";
import { useLayoutEffect, useState, useSyncExternalStore } from "react";

const NONE: ReadonlySet<string> = new Set();

/**
 * How the Queue's list goes from [before] to [after]: "next" as the first song of Up Next plays with
 * History already there, "jump" as any other song does, "leaves" with the songs taken out of it, and
 * "plain" for all else.
 */
const queueStep = (
  before: QueueState,
  after: QueueState,
): { readonly kind: "next" | "jump" | "plain" } | { kind: "leaves"; gone: ReadonlySet<string> } => {
  const from = currentEntry(before)?.key;
  const to = currentEntry(after)?.key;
  if (from !== to) {
    if (from === undefined || to === undefined) return { kind: "plain" };
    if (before.entries[before.index + 1]?.key !== to || after.index !== before.index + 1)
      return { kind: "jump" };
    // The first song in History brings a heading along, which moves the rows after it.
    return { kind: before.index > 0 ? "next" : "plain" };
  }
  const { entries } = after;
  if (
    entries === before.entries ||
    (entries.length >= before.entries.length &&
      before.entries.every((entry, at) => entry.key === entries[at]!.key))
  )
    return { kind: "plain" };
  const stay = new Set(entries.map((entry) => entry.key));
  const gone = before.entries.filter((entry) => !stay.has(entry.key)).map((entry) => entry.key);
  return gone.length === 0 ? { kind: "plain" } : { kind: "leaves", gone: new Set(gone) };
};

/** What the list does before a commit that takes rows out of it (#3358). */
export const makeQueueSteps = () => {
  let goOn = (done: () => void) => done();
  return {
    /** The songs whose rows fade as they leave with the next commit. */
    leaving: makeExternalStore(NONE),
    /** Has the list scroll on to the next song, and calls [done] once Android has been told. */
    goOn: (done: () => void) => goOn(done),
    /** Sets how the list does it. */
    goesOn: (run: typeof goOn) => {
      goOn = run;
      return () => {
        goOn = (done) => done();
      };
    },
  };
};
export type QueueSteps = ReturnType<typeof makeQueueSteps>;

interface Shown {
  readonly queue: QueueState;
  readonly reshuffles: number;
  /** The reorders and jumps so far, each a change of the whole list. */
  readonly orders: number;
}

/**
 * The queue the list draws, one step behind while a step has to be told first (#3358). Android runs a
 * scroll before the rows it was sent after, and takes a row's leaving animation from the last commit
 * that had the row. So the scroll to the next song is sent before the commit that takes its row out,
 * and a removed song's row is told to fade in a commit before its last. Neither can come too late.
 */
export function useQueueInSteps(
  queue: QueueState,
  reshuffles: number,
  steps: QueueSteps,
  moves: boolean,
): Shown {
  const [shown, setShown] = useState<Shown>({ queue, reshuffles, orders: reshuffles });
  /** What waits to be told; the queue may have gone further since. */
  const [step, setStep] = useState<{ queue: QueueState; gone: ReadonlySet<string> | null } | null>(
    null,
  );
  /** The songs whose rows know that they fade, as of the last commit. */
  const told = useSyncExternalStore(steps.leaving.subscribe, steps.leaving.get);
  if (!moves && step !== null) setStep(null);
  if ((step === null || !moves) && (shown.queue !== queue || shown.reshuffles !== reshuffles)) {
    const reordered = shown.reshuffles !== reshuffles;
    const next = moves && !reordered ? queueStep(shown.queue, queue) : null;
    if (next?.kind === "next") setStep({ queue, gone: null });
    else if (next?.kind === "leaves") setStep({ queue, gone: next.gone });
    else
      setShown({
        queue,
        reshuffles,
        orders: shown.orders + (reordered || next?.kind === "jump" ? 1 : 0),
      });
  }

  useLayoutEffect(() => {
    if (step === null) {
      if (steps.leaving.get() !== NONE) steps.leaving.set(NONE);
      return;
    }
    let live = true;
    const take = () => {
      if (!live) return;
      setShown((last) => ({ ...last, queue: step.queue }));
      setStep(null);
    };
    if (step.gone === null) steps.goOn(take);
    else if (told === step.gone) take();
    // The rows' commit brings [told], and with it the one that takes them out.
    else steps.leaving.set(step.gone);
    return () => {
      live = false;
    };
  }, [step, told, steps]);

  return shown;
}
