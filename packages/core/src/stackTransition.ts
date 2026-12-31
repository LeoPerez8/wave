import type { PhoneEffects } from "./phoneEffects.ts";

/** The part of a stack's screen options that decides how a push and a pop arrive. */
export type StackTransition = { readonly animation?: "none" };

const STANDARD: StackTransition = Object.freeze({});
const AT_ONCE: StackTransition = Object.freeze({ animation: "none" });

/**
 * How a stack's push and pop arrive (#1608), as #1551 decided for tabs.
 *
 * - `full`: nothing is set, so the default plays: a fade in place over the whole screen under it
 *   (`rns_page_enter`, in the react-native-screens patch). Android's own slides the page's ground
 *   too, which leaves a strip of the old screen beside it (#3358).
 * - `simple`: the screen shows at once. Android's default slide starts the new screen nearly
 *   transparent and missed 6 UI frames per push (2–4 per pop) on the weak phone. The owner asked
 *   for a fade of at most 80 ms; Android's native-stack fade is fixed at 150 ms
 *   (react-native-screens' `rns_fade_in`, which ignores `animationDuration`), so the fade this
 *   bound allows is none: the first drawn frame is the final one.
 */
export const stackTransition = (effects: PhoneEffects): StackTransition =>
  effects === "simple" ? AT_ONCE : STANDARD;
