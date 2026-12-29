/** Extra crest height in dp, from touch alone and from horizontal speed. */
export const TOUCH_LIFT = 1.4;
export const SPEED_LIFT = 6.7;

export function scrubLift(velocityX: number, reduceMotion: boolean): number {
  "worklet";
  return reduceMotion ? 0 : SPEED_LIFT * Math.min(1, Math.abs(velocityX) / 850);
}

/** Run each exponential for seven time constants, then finish exactly at rest. */
export function scrubDecay(t: number): number {
  "worklet";
  return (1 - Math.exp(-7 * t)) / (1 - Math.exp(-7));
}
