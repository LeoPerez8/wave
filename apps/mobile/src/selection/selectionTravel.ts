import { createContext } from "react";
import type { SharedValue } from "react-native-reanimated";

/**
 * The floating controls on their way into selection mode or out of it (`SelectionLayer`): 0 is
 * the mini player and tab bar, 1 the selection's header and bar.
 */
export interface SelectionTravel {
  readonly progress: SharedValue<number>;
  /** Selection ended and its chrome is on its way out: it shows what was last checked. */
  readonly leaving: boolean;
}

/**
 * Whether the selection bar's glass stands where the tab bar's does: that one then hides, so there is
 * always one glass there and never two.
 */
export const GlassTakenContext = createContext(false);

/** Null where the chrome just stands: Now Playing's and a Settings page's. */
export const SelectionTravelContext = createContext<SelectionTravel | null>(null);

/** The parts of the travel each piece moves in. */
export const TRAVEL = {
  /** The mini player's and tab bar's content goes. */
  navigation: [0, 0.35],
  /** The screen's title goes before the heading that takes its place comes. */
  title: [0, 0.25],
  header: [0.25, 0.7],
} as const;

/** The part of the travel in which the bar's button at [index] rises into place. */
export const buttonPart = (index: number): readonly [number, number] => {
  const late = Math.min(index * 0.06, 0.35);
  return [0.25 + late, 0.65 + late];
};
