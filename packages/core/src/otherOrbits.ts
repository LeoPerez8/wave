/**
 * Home's Other orbits (spec #1965): one carousel per person the owner chose,
 * from the summaries the sync service serves (`OrbitSummary`), and Edit's
 * list of the people to choose from.
 */

import { IN_YOUR_ORBIT_SONGS } from "./magicQueueCarousel.ts";
import type { OrbitSummary } from "./orbitSummary.ts";
import { recentWindowStart } from "./recentWindow.ts";

/** Another account's summary as the sync service serves it, with who it is. */
export interface ServedOrbit {
  readonly accountId: string;
  readonly name: string;
  /** Their photo's address, or null without one. */
  readonly photo: string | null;
  readonly summary: OrbitSummary;
}

/** One person in Edit's list. */
export interface OtherOrbitsEditEntry {
  readonly accountId: string;
  /** Whether the owner chose them. */
  readonly chosen: boolean;
  /** Whether their carousel can show: served, built in the last 14 days, with 9 orbit songs. */
  readonly available: boolean;
  /** Their served summary, or null while the service serves none (made private, or gone). */
  readonly served: ServedOrbit | null;
}

/** What Other orbits shows. */
export interface OtherOrbitsShown {
  /** The carousels, in the chosen order. */
  readonly carousels: readonly ServedOrbit[];
  /** Edit's list: the chosen first, in order, then everyone else who can show, by name. */
  readonly edit: readonly OtherOrbitsEditEntry[];
  /** Whether the card inviting the owner to choose people shows. */
  readonly invitation: boolean;
}

/** What Other orbits is worked out from. */
export interface OtherOrbitsInput {
  /** The chosen account ids, in order (`settings.otherOrbits`). */
  readonly chosen: readonly string[];
  /** The summaries the service serves. */
  readonly served: readonly ServedOrbit[];
  /** This account's id, never shown. */
  readonly self: string;
  readonly now: number;
}

/**
 * What Other orbits shows ([input]): a carousel for each chosen person,
 * in the chosen order, whose summary is served, was built within the last 14
 * days and holds an orbit of 9 songs, never the owner's own. Edit lists the
 * chosen first, in order, those who can't show as unavailable, then everyone
 * else whose carousel could show. The invitation shows while no chosen person
 * shows and someone could.
 */
export const otherOrbitsShown = ({
  chosen,
  served,
  self,
  now,
}: OtherOrbitsInput): OtherOrbitsShown => {
  const from = recentWindowStart(now);
  const shows = (orbit: ServedOrbit): boolean =>
    orbit.accountId !== self &&
    orbit.summary.at >= from &&
    orbit.summary.orbit.length >= IN_YOUR_ORBIT_SONGS;
  const byId = new Map<string, ServedOrbit>();
  for (const orbit of served) if (orbit.accountId !== self) byId.set(orbit.accountId, orbit);
  const picked = [...new Set(chosen)].filter((id) => id !== self);
  const edit: OtherOrbitsEditEntry[] = picked.map((accountId) => {
    const orbit = byId.get(accountId) ?? null;
    return { accountId, chosen: true, available: orbit !== null && shows(orbit), served: orbit };
  });
  const carousels = edit.flatMap((entry) =>
    entry.available && entry.served !== null ? [entry.served] : [],
  );
  const others = [...byId.values()]
    .filter((orbit) => !picked.includes(orbit.accountId) && shows(orbit))
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
    .sort((a, b) => a.name.localeCompare(b.name) || (a.accountId < b.accountId ? -1 : 1));
  for (const orbit of others)
    edit.push({ accountId: orbit.accountId, chosen: false, available: true, served: orbit });
  return {
    carousels,
    edit,
    invitation: carousels.length === 0 && [...byId.values()].some(shows),
  };
};
