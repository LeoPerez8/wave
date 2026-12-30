/** What of Reanimated's spring this reads and writes: `withSpring` returns that object. */
interface Spring {
  velocity: number;
  current: number;
  lastTimestamp: number;
  readonly toValue: number;
  onFrame: (spring: Spring, now: number) => boolean;
  onStart: (
    spring: Spring,
    value: number,
    now: number,
    before: { readonly velocity?: number } | null | undefined,
  ) => void;
}

/**
 * [spring] (what `withSpring` returned) keeping the speed it takes over: the running spring's,
 * and [velocity]'s, a finger's, on top. Reanimated drops a speed that points away from the new
 * target, so a motion turned round halfway would stop dead; a real one slows down first (#3267).
 *
 * [lands]: it ends as it reaches its target instead of swinging past. Not `overshootClamping`,
 * which also ends a spring that first goes back past where it started, as a carried speed does.
 */
export const carryVelocity = (spring: number, velocity = 0, lands = false): number => {
  "worklet";
  const animation = spring as unknown as Spring;
  const start = animation.onStart;
  animation.onStart = (self, value, now, before) => {
    "worklet";
    start(self, value, now, before);
    self.velocity = (before?.velocity ?? 0) + velocity;
    if (!lands) return;
    // Read here: with animations removed, starting it has just replaced its frame.
    const frame = self.onFrame;
    const side = Math.sign(self.toValue - value);
    self.onFrame = (running, at) => {
      "worklet";
      if (frame(running, at)) return true;
      if ((running.current - running.toValue) * side < 0) return false;
      running.current = running.toValue;
      running.velocity = 0;
      running.lastTimestamp = 0;
      return true;
    };
  };
  return spring;
};
