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

/** The card Home shows, or no card. */
export interface HomeRecap {
  readonly period: RecapPeriod | null;
}

export interface HomeRecapInput {
  readonly available: readonly RecapPeriod[] | undefined;
  readonly dismissed: readonly string[];
}

export const startHomeRecap = ({ available, dismissed }: HomeRecapInput): HomeRecap => ({
  // December's monthly Recap comes out after the year. Only years compete on mobile Home.
  period: recapToAnnounce(available?.filter((period) => period.kind === "year") ?? [], dismissed),
});

/**
 * Home takes a newly available Recap only while it's out of sight, so the card is there from the
 * first frame of the return: taken on the return itself, it came in over a Home already on screen
 * and pushed it down (#3358). Pending reads reserve no space. The Recap Home already shows keeps
 * the same period, so Home has nothing new to draw.
 */
export const homeRecapVisibility = (
  state: HomeRecap,
  { visible, ...input }: HomeRecapInput & { readonly visible: boolean },
): HomeRecap => {
  if (visible) return state;
  const next = startHomeRecap(input);
  const same =
    next.period === null
      ? state.period === null
      : state.period !== null && recapId(next.period) === recapId(state.period);
  return same ? state : next;
};
