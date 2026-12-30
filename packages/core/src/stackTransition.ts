import type { PhoneEffects } from "./phoneEffects.ts";

/** The part of a stack's screen options that decides how a push and a pop arrive. */
export type StackTransition = { readonly animation?: "none" | "fade" };

const SLIDE: StackTransition = Object.freeze({});
const FADE: StackTransition = Object.freeze({ animation: "fade" });
const AT_ONCE: StackTransition = Object.freeze({ animation: "none" });

/**
 * How a stack's push and pop arrive (#1608), as #1551 decided for tabs.
 *
 * - `full`: nothing is set, so the platform's slide plays as before.
 * - `simple`: the screen shows at once. The default slide starts the new screen nearly
 *   transparent and missed 6 UI frames per push (2–4 per pop) on the weak phone. The owner asked
 *   for a fade of at most 80 ms; Android's native-stack fade is fixed at 150 ms
 *   (react-native-screens' `rns_fade_in`, which ignores `animationDuration`), so the fade this
 *   bound allows is none: the first drawn frame is the final one.
 *
 * With `full` effects a page a flight opened ([flown], #3312) fades: a slide would carry the list
 * away from under the portrait that grows out of it.
 */
export const stackTransition = (effects: PhoneEffects, flown = false): StackTransition =>
  effects === "simple" ? AT_ONCE : flown ? FADE : SLIDE;
