/**
 * The In Library filter's state for each artist visit: an artist's page and
 * its Songs screen share it while either is mounted, and a visit starts with
 * the filter off (docs/spec.md › In Library). Nothing is saved.
 */

/** A screen holding the visit; releasing it is calling it. */
export type InLibraryHold = () => void;

/** One artist visit's filter, and how many of its screens hold it. */
export type InLibraryVisit = { on: boolean; holds: number };

/**
 * The visits kept in [visits], which the caller owns so the module holding it
 * states its bound (Performance rules, 12): one entry per visit under way.
 */
export const createInLibraryVisits = (visits: Map<string, InLibraryVisit>) => {
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  return {
    /** Whether the filter is on in [key]'s visit; off when no visit is under way. */
    on: (key: string): boolean => visits.get(key)?.on ?? false,
    /** Turns the filter of [key]'s visit on or off; with no screen of it holding the visit, nothing. */
    toggle: (key: string): void => {
      const visit = visits.get(key);
      if (visit === undefined) return;
      visit.on = !visit.on;
      notify();
    },
    /**
     * Tells [key]'s visit whether its pill is [offered]: a filter not offered
     * turns off, so a pill that comes back later shows off.
     */
    offer: (key: string, offered: boolean): void => {
      const visit = visits.get(key);
      if (offered || visit === undefined || !visit.on) return;
      visit.on = false;
      notify();
    },
    /** Holds [key]'s visit while a screen of it is mounted; the last one leaving ends it. */
    hold: (key: string): InLibraryHold => {
      const visit = visits.get(key) ?? { on: false, holds: 0 };
      visit.holds += 1;
      visits.set(key, visit);
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        visit.holds -= 1;
        if (visit.holds > 0 || visits.get(key) !== visit) return;
        visits.delete(key);
        notify();
      };
    },
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
