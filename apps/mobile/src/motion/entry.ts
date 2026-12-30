import { Easing } from "react-native-reanimated";

/**
 * How content that a tap brings in arrives: it slides a short way from where
 * the tap points while it fades in, ease-out exponential, so it answers fast
 * and settles quietly. With reduce motion it only fades.
 */
export const ENTRY = {
  ease: Easing.out(Easing.exp),
  /** A tab switch hints at its direction with a short 8dp travel. */
  slide: 8,
  slideMs: 180,
  riseMs: 220,
  /**
   * The opacity a tapped tab starts from. Not 0: the tab's content is there
   * from the first frame (at once for a kept tab), and fading it up from
   * nothing hid it behind near-blank first frames on every switch.
   */
  tabOpacity: 0.5,
  /** The reduce-motion fade. */
  fadeMs: 150,
} as const;
