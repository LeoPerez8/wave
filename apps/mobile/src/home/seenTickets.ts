import { showInStates } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";
import { showStates } from "@/settings/showStates";

import { knownHomeFollow } from "./knownHomeFollow";

/**
 * The shows whose Home ticket was dealt with on this phone: sent to the back, hidden, or opened
 * at its artist or link (#3219). With nothing stored, the shows this phone already had count as
 * seen, so an update stamps only what arrives after it. Those the chosen states hide don't: they
 * were never on Home (#3272).
 */
export const seenTickets = persistedSetting<ReadonlySet<string>>({
  key: "home.seenTickets",
  read(raw) {
    try {
      const ids: unknown = raw && JSON.parse(raw);
      if (Array.isArray(ids) && ids.every((id) => typeof id === "string")) return new Set(ids);
    } catch {
      // A damaged value starts over from the shows already known.
    }
    const states = showStates.get();
    const known = knownHomeFollow.get()?.shows.filter((show) => showInStates(show, states));
    return new Set(known?.map((show) => show.id));
  },
  write: (ids) => JSON.stringify([...ids]),
});

let kept = false;

/** Stores the first value once, or later launches would count every new show as already known. */
export function keepSeenTickets(): void {
  if (kept) return;
  kept = true;
  seenTickets.set(new Set(seenTickets.get()));
}

export function markTicketSeen(id: string): void {
  const seen = seenTickets.get();
  if (!seen.has(id)) seenTickets.set(new Set(seen).add(id));
}
