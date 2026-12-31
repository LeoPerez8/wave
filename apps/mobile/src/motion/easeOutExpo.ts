/**
 * Fast to respond, quiet to settle: `Easing.out(Easing.exp)`, held at the start before it. A motion
 * started from JS begins now, but its next frame is stamped with when the frame began, which can be
 * earlier: the bare curve is so steep there that 2 ms threw a sheet 60 dp past where it stood (#3358).
 */
export const easeOutExpo = (at: number): number => {
  "worklet";
  return at <= 0 ? 0 : 1 - Math.pow(2, -10 * at);
};
