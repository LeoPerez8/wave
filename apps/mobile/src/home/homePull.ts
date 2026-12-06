/**
 * Pulling Home down (docs/spec.md, Home, "Pull to refresh"): every row Home
 * shows that can get new picks (Magic Queue, Artist mixes, Genre mixes when
 * shown) offers its refresh here while it's drawn and not selecting, and a
 * pull runs each one that isn't already refreshing, the same as its own
 * refresh button. A row hidden from Home is never drawn, so it never offers.
 */

/** A row's refresh as Home's pull runs it. */
export interface HomeRefresh {
  /** Gets the row new picks, as its refresh button does. */
  readonly run: () => void;
  /** The row is refreshing (or still building): a pull leaves it to finish. */
  readonly busy: boolean;
  /**
   * The row whose picks this row is drawn from (the Magic Queue from Artist
   * mixes' songs while its pool is empty): while that row is offered, its
   * refresh or build redraws this one, so a pull leaves this one alone.
   */
  readonly follows?: string | undefined;
}

/** Each row's latest offer, under a token so an old offer withdrawn late leaves a newer one. */
const offers = new Map<string, { readonly refresh: HomeRefresh; readonly token: object }>();
/** How many drawn rows offer under each id: more than one means two copies of a row are live. */
const live = new Map<string, number>();
const listeners = new Set<() => void>();

const tell = () => {
  for (const listener of listeners) listener();
};

/**
 * Offers row [id]'s [refresh] to Home's pull, in place of what it offered
 * before. Returns the withdrawal, for when the row leaves Home or stops
 * offering.
 */
export const offerHomeRefresh = (id: string, refresh: HomeRefresh): (() => void) => {
  const token = {};
  const wasPullable = offers.size > 0;
  offers.set(id, { refresh, token });
  live.set(id, (live.get(id) ?? 0) + 1);
  if (!wasPullable) tell();
  let withdrawn = false;
  return () => {
    if (withdrawn) return;
    withdrawn = true;
    const left = (live.get(id) ?? 1) - 1;
    if (left > 0) live.set(id, left);
    else live.delete(id);
    if (offers.get(id)?.token !== token) return;
    offers.delete(id);
    if (offers.size === 0) tell();
  };
};

/** Whether any row offers a refresh: without one, Home can't be pulled. */
export const homePullable = (): boolean => offers.size > 0;

/** Hears Home turning pullable or no longer pullable; returns the unsubscribe. */
export const subscribeHomePullable = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** What a pull did with one offered row, for the app log. */
export interface HomePullOutcome {
  readonly id: string;
  /**
   * `ran`: refreshed; `busy`: left to finish its run; `follows`: left to the
   * row it's drawn from; `failed`: its refresh threw (the others still ran).
   */
  readonly outcome: "ran" | "busy" | "follows" | "failed";
  /** How many drawn copies of the row offered under its id (one, normally). */
  readonly copies: number;
  readonly error?: string;
}

/**
 * Home pulled down: refreshes every offered row that isn't refreshing
 * already, and says what it did with each one.
 */
export const pullHome = (): HomePullOutcome[] => {
  const decided = [...offers].map(([id, { refresh }]) => ({
    id,
    refresh,
    outcome: refresh.busy
      ? ("busy" as const)
      : refresh.follows !== undefined && offers.has(refresh.follows)
        ? ("follows" as const)
        : ("ran" as const),
    copies: live.get(id) ?? 0,
  }));
  return decided.map(({ id, refresh, outcome, copies }) => {
    if (outcome !== "ran") return { id, outcome, copies };
    try {
      refresh.run();
      return { id, outcome, copies };
    } catch (cause) {
      return { id, outcome: "failed", copies, error: String(cause) };
    }
  });
};
