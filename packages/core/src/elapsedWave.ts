/**
 * The elapsed part of the Now Playing scrubber: a wave at rest, the same shape
 * as the playing song's underline, that meets the flat remaining line at the
 * playhead.
 */

import { halfWaves } from "./wavyUnderline.ts";

export type ElapsedWave = {
  /** How far the playhead is from the bar's left end, in dp. */
  length: number;
  /** Length of one full crest-and-trough, in dp. */
  wavelength: number;
  /** Height of a crest above the centre line, in dp. */
  amplitude: number;
  /** Extra height in dp near the playhead during a scrub and its release. */
  lift?: number;
};

/** The wave's SVG path. Runs on the UI thread too (a worklet), as the scrubber follows a finger. */
export const elapsedWavePath = ({
  length,
  wavelength,
  amplitude,
  lift = 0,
}: ElapsedWave): string => {
  "worklet";
  if (length <= 0) return "";
  const half = wavelength / 2;
  const whole = Math.floor(length / half);
  // Beyond three falloff widths the lift is under 0.002 dp. Keep that
  // stretch in the same compact SVG shorthand as the resting wave.
  const still = lift > 0 ? Math.max(0, Math.floor((length - 94) / half)) : whole;
  let d = halfWaves(still, wavelength, amplitude);
  for (let i = still; i * half < length; i++) {
    const start = i * half;
    const end = Math.min(start + half, length);
    const mid = (start + end) / 2;
    const distance = length - mid;
    const height =
      lift > 0 ? amplitude + lift * Math.exp(-(((distance - 19) / 25) ** 2)) : amplitude;
    // Scale the last, incomplete half-wave so it lands exactly on the dot.
    const bend = 2 * height * ((end - start) / half) * (i % 2 === 0 ? -1 : 1);
    d += `Q${mid} ${amplitude + bend} ${end} ${amplitude}`;
  }
  return d;
};
