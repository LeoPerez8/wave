import { parseRecapId, periodOut, recapId, recapToAnnounce, type RecapPeriod } from "./recap.ts";

/** The last discovered periods, available before a new session's history read. */
export const parseKnownRecaps = (
  stored: string | null,
  now?: number,
): readonly RecapPeriod[] | undefined => {
  if (stored === null) return undefined;
  try {
    const ids: unknown = JSON.parse(stored);
    if (!Array.isArray(ids)) return undefined;
    const periods: RecapPeriod[] = [];
    for (const id of ids) {
      if (typeof id !== "string") return undefined;
      const period = parseRecapId(id);
      if (period === null) return undefined;
      // A previous version may have announced a year before the current release date.
      if (now === undefined || periodOut(period) <= now) periods.push(period);
    }
    return periods;
  } catch {
    return undefined;
  }
};

export const storedKnownRecaps = (periods: readonly RecapPeriod[] | undefined): string | null =>
  periods === undefined ? null : JSON.stringify(periods.map(recapId));

/** Home keeps this card, or no card, until the next visit. */
export interface HomeRecap {
  readonly visible: boolean;
  readonly period: RecapPeriod | null;
}

export interface HomeRecapInput {
  readonly available: readonly RecapPeriod[] | undefined;
  readonly dismissed: readonly string[];
  readonly visible: boolean;
}

export const startHomeRecap = ({ available, dismissed, visible }: HomeRecapInput): HomeRecap => ({
  visible,
  // December's monthly Recap comes out after the year. Only years compete on mobile Home.
  period: recapToAnnounce(available?.filter((period) => period.kind === "year") ?? [], dismissed),
});

/**
 * Only returning to Home adopts newly available Recaps. Pending reads reserve
 * no space. A return announcing the Recap Home already shows keeps the same
 * period, so Home has nothing new to draw.
 */
export const homeRecapVisibility = (state: HomeRecap, input: HomeRecapInput): HomeRecap => {
  if (state.visible === input.visible) return state;
  if (!input.visible) return { ...state, visible: false };
  const next = startHomeRecap(input);
  const same =
    next.period === null
      ? state.period === null
      : state.period !== null && recapId(next.period) === recapId(state.period);
  return same ? { visible: true, period: state.period } : next;
};
