import type { OverlayRect } from "@wave/core";

/** What a flight's copy follows from one place to the other. All of it is fixed while it flies. */
export interface FlightLeg {
  readonly from: OverlayRect;
  /** The size the copy is laid out at: the larger of the two ends, so it is only ever scaled down. */
  readonly base: { readonly width: number; readonly height: number };
  /** Font sizes as drawn at each end. A copy without them stretches from box to box. */
  readonly text?: { readonly from: number; readonly to: number } | undefined;
  readonly radius: { readonly from: number; readonly to: number };
  readonly opacity: { readonly from: number; readonly to: number };
  /** How far the path arcs up at its middle, in dp. */
  readonly lift: number;
  /** The part of the flight this copy moves in, of 0 to 1. */
  readonly window: readonly [number, number];
  readonly ease: "inOut" | "out";
}

export const mix = (from: number, to: number, at: number): number => {
  "worklet";
  return from + (to - from) * at;
};

/** How far along its path a copy is when its flight is at [progress]. */
export const flightAt = (
  progress: number,
  { window: [start, end], ease }: Pick<FlightLeg, "window" | "ease">,
): number => {
  "worklet";
  const t = Math.max(0, Math.min(1, (progress - start) / Math.max(end - start, 1e-6)));
  if (ease === "out") return 1 - (1 - t) ** 3;
  return t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
};

/** How much of the colour it crosses over a text has taken at [progress] (`FlightPart.over`). */
export const coveredAt = (
  progress: number,
  [enters, inside, leaves, outside]: readonly [number, number, number, number],
): number => {
  "worklet";
  const share = (start: number, end: number) =>
    Math.max(0, Math.min(1, (progress - start) / Math.max(end - start, 1e-6)));
  return share(enters, inside) - share(leaves, outside);
};

/** Where a copy laid out at the window's origin stands, [at] of the way along its path to [to]. */
export const flightFrame = (at: number, leg: FlightLeg, to: OverlayRect) => {
  "worklet";
  const { from, base, text } = leg;
  const left = mix(from.left, to.left, at);
  const middle = mix(from.top + from.bottom, to.top + to.bottom, at) / 2;
  const scaleX = text
    ? mix(text.from, text.to, at) / Math.max(text.from, text.to)
    : mix(from.right - from.left, to.right - to.left, at) / base.width;
  const scaleY = text ? scaleX : mix(from.bottom - from.top, to.bottom - to.top, at) / base.height;
  return {
    // A view scales about its centre.
    translateX: left + ((scaleX - 1) * base.width) / 2,
    translateY: middle - base.height / 2 - leg.lift * Math.sin(Math.PI * at),
    scaleX,
    scaleY,
    // The corner as seen stays between the two ends' own, whatever the scale.
    borderRadius: mix(leg.radius.from, leg.radius.to, at) / Math.sqrt(scaleX * scaleY),
    opacity: mix(leg.opacity.from, leg.opacity.to, at),
  };
};
