/** Catalog/page writes have no LibraryChange kind; keep their graph version here. */
import type { CandidatesAdded } from "@wave/client/db/candidateCatalog";

/**
 * What a catalog or page write tells: its kind, and for a catalog add what it
 * wrote and what left (absent: anything may have changed).
 */
type Listener = (kind: "catalog" | "similar", added?: CandidatesAdded) => void;
const listeners = new Set<Listener>();
export const artistGraphSourcesChanged = (
  kind: "catalog" | "similar",
  added?: CandidatesAdded,
): void => {
  for (const listener of listeners) listener(kind, added);
};
export const onArtistGraphSourcesChanged = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
