/**
 * Offline, the songs that play rise to the top of a list Wave itself built. The rest, dimmed, go
 * under them. Each song keeps its number, and the list's own order comes back with the connection.
 */

import { SMART_PLAY_CONTEXT } from "./madeForYou.ts";
import type { QueueContext } from "./queue.ts";

/** A drop or a return shorter than this moves nothing. */
const SETTLES_MS = 4000;

/** Whether Wave ordered the list played from [context]. One the owner ordered is theirs. */
export const raisesPlayable = (context: QueueContext): boolean =>
  context.kind === SMART_PLAY_CONTEXT || context.kind === "discoverMix";

/**
 * How long the connection must stay as it is before the list changes its order, or null when it
 * stays as it shows: it already fits, it is the owner's, or a finger [held] it.
 */
export const raiseWait = ({
  context,
  raised,
  offline,
  held,
}: {
  readonly context: QueueContext;
  /** What plays is at its top now. */
  readonly raised: boolean;
  readonly offline: boolean;
  /** It is being selected from or dragged in. */
  readonly held: boolean;
}): number | null => (held || !raisesPlayable(context) || raised === offline ? null : SETTLES_MS);

/** [rows] with what [plays] first, and how many those are: Shuffle draws from them alone. */
export const playableFirst = <T>(
  rows: readonly T[],
  plays: (row: T) => boolean,
): { readonly rows: readonly T[]; readonly playing: number } => {
  const here = rows.filter(plays);
  const playing = here.length;
  // The same list back when nothing moves, so nothing is drawn again.
  if (here.every((row, index) => row === rows[index])) return { rows, playing };
  return { rows: [...here, ...rows.filter((row) => !plays(row))], playing };
};
