/**
 * The ghost wave (Ghost wave, #1498): while the network holds the playing song
 * up (`networkSignal` Offline or Slow), a faint wave runs along the mini
 * player's edge, and Now Playing's progress bar sends its packets as often.
 */

/** How long one run takes while Offline, and while Slow. */
export const GHOST_WAVE = {
  offlinePeriodMs: 2400,
  slowPeriodMs: 3600,
} as const;

/**
 * The mini player's ghost wave, drawn natively along the pill's bottom edge
 * (`wave_ghost_offline.xml`, `wave_ghost_slow.xml`, checked against this by a
 * test): a faint 1.5dp line about 60dp long.
 */
export const MINI_GHOST_WAVE = {
  length: 60,
  stroke: 1.5,
  wavelength: 9,
  amplitude: 1.5,
  /** The opacity it leaves the pill's left end with, fading to nothing on the way. */
  opacity: 0.7,
  /** How far it travels, beyond the widest pill, so it's faded out before it leaves. */
  travel: 480,
} as const;

/**
 * The mini player's ghost wave as an SVG path from x = 0 to its length, with
 * its centre line at y = amplitude (a box 2 × amplitude tall): flat at the
 * tail (the left), full at the head.
 */
export const miniGhostWavePath = (): string => {
  const { length, wavelength, amplitude } = MINI_GHOST_WAVE;
  let d = "";
  for (let x = 0; x <= length; x += 1) {
    const y = amplitude - amplitude * (x / length) * Math.sin((2 * Math.PI * x) / wavelength);
    d += `${d === "" ? "M" : "L"}${x} ${Number(y.toFixed(2))}`;
  }
  return d;
};
