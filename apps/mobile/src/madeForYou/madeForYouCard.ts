import { isMadeForYouId, type MadeForYouId } from "@wave/core";

/**
 * One of Home's Made for you cards, as Home draws it and keeps it for its next
 * cold start (`homeSnapshot.ts`): the playlist's id (its name is drawn in the
 * language of the moment), its song count and its mosaic's covers.
 */
export interface MadeForYouCard {
  readonly id: MadeForYouId;
  readonly count: number;
  readonly paths: readonly string[];
}

/** Whether a kept card is one this Wave draws: its id known, its count and covers there. */
export const isMadeForYouCard = (value: unknown): value is MadeForYouCard => {
  if (typeof value !== "object" || value === null) return false;
  const card = value as Partial<Record<keyof MadeForYouCard, unknown>>;
  return (
    typeof card.id === "string" &&
    isMadeForYouId(card.id) &&
    typeof card.count === "number" &&
    Array.isArray(card.paths) &&
    card.paths.every((path) => typeof path === "string")
  );
};
