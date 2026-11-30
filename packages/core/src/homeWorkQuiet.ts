/**
 * When Home's background work (the mixes' builds and re-ranks, the
 * recommendation snapshot, the artist graph) may take its next slice on a
 * weak phone (#1593): only once the owner has stopped navigating, never in
 * the slices between taps, where its blocks would land on the next tap.
 *
 * On a phone judged weak by its own frame times (`EffectsVerdict` "simple"),
 * Home's work waits until no finger has touched Wave for `quietMs`, and
 * takes nothing in the first `startDelayMs` after Home first settles, when
 * the owner is most likely to start navigating. Someone waiting for the work
 * (a Magic Queue started off Home waiting for the snapshot) opens it at
 * once, as before. A strong phone keeps the gate it had: none of this.
 *
 * The values come from the weak phone's own log (docs/performance/1593-home-work-waits.md):
 * across 19 sessions of 0.92 to 1.0.0, a quarter of the gaps between two
 * navigations in a run were under 1.45 s, and the first navigation came
 * 2.3 s after Home's first screen in a quarter of the sessions, 7.5 s in half.
 */

/** How long Home's work waits, on a weak phone. */
export interface HomeWorkQuietLimits {
  /** No slice until no finger has touched Wave for this long. */
  readonly quietMs: number;
  /** No slice for this long after Home first settles. */
  readonly startDelayMs: number;
}

export const HOME_WORK_QUIET: HomeWorkQuietLimits = {
  quietMs: 1_500,
  startDelayMs: 7_500,
};

/** What Home's gate knows, on the clock its caller uses. */
export interface HomeWorkQuiet {
  /** Whether the phone was judged weak (its effects verdict is "simple"). */
  readonly weak: boolean;
  /** Whether someone off Home waits for the work now. */
  readonly wanted: boolean;
  /** Whether a finger is on Wave now. */
  readonly fingerDown: boolean;
  /** When a finger last went down or lifted, or null before any touch. */
  readonly touchedAt: number | null;
  /** When Home first settled (showed its first content), or null before. */
  readonly settledAt: number | null;
}

/**
 * From when Home's work may take its next slice: `-Infinity` when nothing in
 * this rule holds it (a strong phone, someone waiting), `Infinity` while it
 * can't yet say (a finger down, Home not settled), else the later of the end
 * of the start delay and the end of the quiet after the last touch. Home's
 * other gates (its sight, its first content, a tap's transition) apply on top.
 */
export const homeWorkOpensAt = (
  { weak, wanted, fingerDown, touchedAt, settledAt }: HomeWorkQuiet,
  limits: HomeWorkQuietLimits = HOME_WORK_QUIET,
): number => {
  if (!weak || wanted) return Number.NEGATIVE_INFINITY;
  if (fingerDown || settledAt === null) return Number.POSITIVE_INFINITY;
  const started = settledAt + limits.startDelayMs;
  return touchedAt === null ? started : Math.max(started, touchedAt + limits.quietMs);
};
