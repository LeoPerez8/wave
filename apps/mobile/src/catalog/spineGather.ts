import type { SpineLayout } from "@wave/core";

/** A place of the old spine: where it was, and how far it goes to the new place it gathers at. */
export interface GatheredPlace {
  readonly index: number;
  readonly top: number;
  readonly by: number;
}

/**
 * Where the drawn places of [old] gather as the spine becomes [now]: in even groups, in order, one
 * at each new place, so 27 letters become three months nine by nine.
 */
export const gatheredPlaces = (old: SpineLayout, now: SpineLayout): readonly GatheredPlace[] =>
  old.slots.flatMap((slot, index) => {
    if (!slot.label) return [];
    const top = index * old.slotHeight;
    const into = Math.floor((index * now.slots.length) / old.slots.length);
    const middle = (into + 0.5) * now.slotHeight - old.slotHeight / 2;
    return [{ index, top, by: now.slots.length === 0 ? 0 : middle - top }];
  });
