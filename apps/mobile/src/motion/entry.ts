import { easeOutExpo } from "@/motion/easeOutExpo";

/**
 * How content that a tap brings in arrives: it slides a short way from where
 * the tap points while it fades in, ease-out exponential, so it answers fast
 * and settles quietly. With reduce motion it only fades.
 */
export const ENTRY = {
  ease: easeOutExpo,
  slideMs: 180,
  riseMs: 220,
  /** The reduce-motion fade. */
  fadeMs: 150,
} as const;
