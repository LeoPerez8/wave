/**
 * Plays summed per song. Whose plays are whose is the store's: every play points at a song
 * (#2468; docs/spec.md, Track identity), so a file and its stream sum as one song before any
 * count reaches Core.
 */

/** Plays summed: how many counted, the time listened and the latest play's start. */
export interface PlaySums {
  readonly countedPlays: number;
  readonly listenedMs: number;
  readonly latestPlayAt: number;
}
