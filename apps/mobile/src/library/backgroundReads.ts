import type { ReplayWait } from "@wave/client/db/offThreadReads";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

/**
 * A background job's Library reads (#1652): a read replayed off the JS thread for one runs none
 * of its JS steps (its passes, its rows' mapping, its working out, the job's code after it) while
 * a finger is down on a row with a long-press menu, until the finger lifts or the menu draws its
 * first frame (4 s at most). Its answers wait meanwhile, so a read started before the touch no
 * longer lands between the touch and the menu. Reads nobody marked (the menu's own, a tap's
 * screen) never wait, and never queue behind one that does (`readConnections`).
 */
export const BackgroundReads = Context.Reference<boolean>("@wave/mobile/library/BackgroundReads", {
  defaultValue: () => false,
});

/** [effect] with its Library reads a background job's: they wait out a menu press. */
export const asBackgroundReads = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> => Effect.provideService(effect, BackgroundReads, true);

let wait: ReplayWait = () => null;

/** What background reads wait for: the app's menu press (`backgroundWork.ts`). */
export const waitBackgroundReadsWith = (next: ReplayWait): void => {
  wait = next;
};

/** The wait a background job's read asks before each of its JS steps. */
export const backgroundReadWait: ReplayWait = () => wait();
