import * as Effect from "effect/Effect";

import { readMadeForYouRows } from "./madeForYouInputs";

let held = false;

/**
 * Canvas: picked rows read from now on never come, so a re-pick waits and the last lists stay,
 * as the page shows them just after a save (#2822's `smart-rules-updating`).
 */
export const holdPickedRows = (): void => {
  held = true;
};

/** The full rows of the songs [ids] Made for you picked, unless the canvas holds them back. */
export const readPickedRows = (ids: readonly number[]): ReturnType<typeof readMadeForYouRows> =>
  Effect.suspend(() => (held ? Effect.never : readMadeForYouRows(ids)));
