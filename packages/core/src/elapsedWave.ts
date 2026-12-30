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
  /** Put the local lift at the start of this lobe (the remaining side of the playhead). */
  liftAtStart?: boolean;
  /** A temporary pulse: its centre along the elapsed wave and its height in dp. */
  pulse?: { readonly position: number; readonly lift: number };
};

/** The wave's SVG path. Runs on the UI thread too (a worklet), as the scrubber follows a finger. */
export const elapsedWavePath = ({
  length,
  wavelength,
  amplitude,
  lift = 0,
  liftAtStart = false,
  pulse,
}: ElapsedWave): string => {
  "worklet";
  if (length <= 0) return "";
  const half = wavelength / 2;
  const whole = Math.floor(length / half);
  // Beyond three falloff widths the lift is under 0.002 dp. Keep that
  // stretch in the same compact SVG shorthand as the resting wave.
  const nearPlayhead =
    lift > 0 ? (liftAtStart ? 0 : Math.max(0, Math.floor((length - 94) / half))) : whole;
  const nearPulse =
    pulse !== undefined && pulse.lift > 0
      ? Math.max(0, Math.floor((pulse.position - 56) / half))
      : whole;
  const still = Math.min(nearPlayhead, nearPulse);
  let d = halfWaves(still, wavelength, amplitude);
  for (let i = still; i * half < length; i++) {
    const start = i * half;
    const end = Math.min(start + half, length);
    const mid = (start + end) / 2;
    const distance = liftAtStart ? mid : length - mid;
    const dragHeight =
      lift > 0 ? amplitude + lift * Math.exp(-(((distance - 19) / 25) ** 2)) : amplitude;
    const pulseHeight =
      pulse !== undefined && pulse.lift > 0
        ? pulse.lift * Math.exp(-(((mid - pulse.position) / 16) ** 2))
        : 0;
    const height = dragHeight + pulseHeight;
    // Scale the last, incomplete half-wave so it lands exactly on the dot.
    const bend = 2 * height * ((end - start) / half) * (i % 2 === 0 ? -1 : 1);
    d += `Q${mid} ${amplitude + bend} ${end} ${amplitude}`;
  }
  return d;
};

export interface ScrubberWaveInput {
  /** The full bar width in dp. */
  readonly width: number;
  /** The playhead's position in dp, clamped to the bar. */
  readonly position: number;
  readonly wavelength: number;
  readonly amplitude: number;
  /** Local touch and speed lift, applied on both sides of the playhead. */
  readonly lift?: number;
  /** A pulse's absolute position on the full bar and its height in dp. */
  readonly pulse?: { readonly position: number; readonly lift: number; readonly reach?: number };
}

/** The globally anchored crest shared by the full-width and split scrubber paths. */
const scrubberCrest = (
  midpoint: number,
  position: number,
  amplitude: number,
  lift: number,
  pulse: ScrubberWaveInput["pulse"],
  index: number,
): number => {
  "worklet";
  const sideLift = lift > 0 ? lift * Math.exp(-(((midpoint - position) / 25) ** 2)) : 0;
  const pulseLift =
    pulse !== undefined && pulse.lift > 0
      ? pulse.lift * Math.exp(-(((midpoint - pulse.position) / (pulse.reach ?? 16)) ** 2))
      : 0;
  return (index % 2 === 0 ? -1 : 1) * 2 * (amplitude + sideLift + pulseLift);
};

/** One globally anchored path shared by both scrubber colors. Local lift never resets its phase. */
export const scrubberWavePath = ({
  width,
  position,
  wavelength,
  amplitude,
  lift = 0,
  pulse,
}: ScrubberWaveInput): string => {
  "worklet";
  const boundedWidth = Math.max(0, width);
  if (boundedWidth <= 0 || wavelength <= 0) return "";
  const join = Math.max(0, Math.min(boundedWidth, position));
  const half = wavelength / 2;
  const segments = Math.ceil(boundedWidth / half);
  let d = "M0 0";
  for (let i = 0; i < segments; i++) {
    const start = i * half;
    const end = Math.min(start + half, boundedWidth);
    const t = (end - start) / half;
    const mid = (start + end) / 2;
    const crest = scrubberCrest(mid, join, amplitude, lift, pulse, i);
    // De Casteljau clipping keeps the final partial half-wave on the same global phase.
    const clippedControlY = t * crest;
    const clippedEndY = 2 * t * (1 - t) * crest;
    d += `Q${(start + end) / 2} ${clippedControlY} ${end} ${clippedEndY}`;
  }
  return d;
};

/** The same globally phased scrubber wave as two bounded paths meeting at the playhead. */
export const scrubberWaveSegments = (
  input: ScrubberWaveInput,
): {
  readonly elapsed: string;
  readonly remaining: string;
} => {
  "worklet";
  const { width, wavelength, amplitude, lift = 0, pulse } = input;
  const boundedWidth = Math.max(0, width);
  if (boundedWidth <= 0 || wavelength <= 0) return { elapsed: "", remaining: "" };
  const join = Math.max(0, Math.min(boundedWidth, input.position));
  const half = wavelength / 2;
  const paths = { elapsed: "", remaining: "" };
  const append = (
    side: "elapsed" | "remaining",
    x0: number,
    y0: number,
    cx: number,
    cy: number,
    x1: number,
    y1: number,
  ) => {
    const path = paths[side];
    paths[side] =
      path === "" ? `M${x0} ${y0}Q${cx} ${cy} ${x1} ${y1}` : `${path}Q${cx} ${cy} ${x1} ${y1}`;
  };
  const segments = Math.ceil(boundedWidth / half);
  for (let i = 0; i < segments; i++) {
    const x0 = i * half;
    const x1 = Math.min(x0 + half, boundedWidth);
    const fraction = (x1 - x0) / half;
    const mid = (x0 + x1) / 2;
    const crest = scrubberCrest(mid, join, amplitude, lift, pulse, i);
    const p0 = { x: x0, y: 0 };
    const p1 = { x: mid, y: fraction * crest };
    const p2 = { x: x1, y: 2 * fraction * (1 - fraction) * crest };
    if (join <= x0) {
      append("remaining", p0.x, p0.y, p1.x, p1.y, p2.x, p2.y);
    } else if (join >= x1) {
      append("elapsed", p0.x, p0.y, p1.x, p1.y, p2.x, p2.y);
    } else {
      const t = (join - x0) / (x1 - x0);
      const q0 = { x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t };
      const q1 = { x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t };
      const split = { x: q0.x + (q1.x - q0.x) * t, y: q0.y + (q1.y - q0.y) * t };
      append("elapsed", p0.x, p0.y, q0.x, q0.y, split.x, split.y);
      append("remaining", split.x, split.y, q1.x, q1.y, p2.x, p2.y);
    }
  }
  return paths;
};
