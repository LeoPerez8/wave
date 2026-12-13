import type { MagicPlayEnd, MagicPlayLog, MagicSession } from "@wave/core";

/** What the Magic Queue's play recorder reads and writes. */
export interface MagicPlayRecorderDeps {
  /** The Magic Queue session whose queue is playing, if any. */
  readonly session: () => MagicSession | null;
  readonly save: (session: MagicSession) => void;
  readonly plays: Pick<MagicPlayLog, "playEnded">;
}

/**
 * Keeps each play a Magic Queue batch brought, with its session, batch and slot, for the
 * early-skip report (Core's `createMagicPlayLog`, #2115), and saves the session that no longer
 * holds that song's origin.
 */
export const magicPlayRecorder =
  ({ session, save, plays }: MagicPlayRecorderDeps) =>
  (end: MagicPlayEnd): void => {
    const live = session();
    if (live === null) return;
    const next = plays.playEnded(live, end);
    if (next !== null) save(next);
  };
