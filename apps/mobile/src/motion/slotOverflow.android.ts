/**
 * Clips as "hidden" does. Yoga gives a "hidden" box's height to its content as the room there is,
 * and in a closed slot's 0 it answers 0 without measuring: the slot never learnt it had content
 * again and stayed closed. A "scroll" box's content is measured at its own height.
 */
export const SLOT_OVERFLOW = "scroll";
