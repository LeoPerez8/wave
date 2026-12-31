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
  /** How far it swings to the right there, in dp. */
  readonly swing?: number | undefined;
  /** The part of the flight this copy moves in, of 0 to 1. */
  readonly window: readonly [number, number];
  readonly ease: "inOut" | "out";
}

export const mix = (from: number, to: number, at: number): number => {
  "worklet";
  return from + (to - from) * at;
};

/**
 * The corner [at] of the way between two boxes, given each one's radius and shorter side. From or to
 * a circle it keeps its share of the side, so a portrait that grows is round for longer than its
 * first few dp; otherwise it is the corner as drawn.
 */
export const cornerAt = (
  at: number,
  from: { readonly radius: number; readonly side: number },
  to: { readonly radius: number; readonly side: number },
): number => {
  "worklet";
  const share = (radius: number, side: number) => Math.min(0.5, radius / Math.max(side, 1e-6));
  const [start, end] = [share(from.radius, from.side), share(to.radius, to.side)];
  return Math.max(start, end) < 0.5
    ? mix(from.radius, to.radius, at)
    : mix(start, end, at) * mix(from.side, to.side, at);
};

/**
 * The share of the flight in which a copy covers its end again, on the way back from it. It stands
 * still meanwhile: one that moved would show beside what it covers.
 */
export const COVERS_IN = 0.1;

/**
 * How much of a copy shows over the end it has landed on, which shows under it by then. [turned] is
 * how far the flight had come as it turned round: from its very end the copy is whole again within
 * `COVERS_IN`, by the time it leaves.
 */
export const dissolvedAt = (progress: number, landed: number, turned = 0): number => {
  "worklet";
  const gone = (progress - landed) / Math.max(turned === 1 ? COVERS_IN : 1 - landed, 1e-6);
  return 1 - Math.max(0, Math.min(1, gone));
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

/**
 * Where a copy goes home to, back at [progress] from the turn it made at [turned]: from where it
 * [tookOff] to where its source is [now], which is still moving.
 */
export const homeFrom = (
  progress: number,
  turned: number,
  tookOff: OverlayRect,
  now: OverlayRect,
): OverlayRect => {
  "worklet";
  const at = Math.min(1, progress / Math.max(turned, 1e-6));
  return {
    left: mix(now.left, tookOff.left, at),
    top: mix(now.top, tookOff.top, at),
    right: mix(now.right, tookOff.right, at),
    bottom: mix(now.bottom, tookOff.bottom, at),
  };
};

/**
 * Where a copy laid out at the window's origin stands, [at] of the way along its path to [to].
 * [from] is its source as it was at takeoff, when that had moved or shrunk from the leg's own.
 */
export const flightFrame = (
  at: number,
  leg: FlightLeg,
  to: OverlayRect & { readonly opacity?: number | undefined },
  from: OverlayRect = leg.from,
) => {
  "worklet";
  const { base, text } = leg;
  // How large the source is by now, for what is a size there: its letters and its corner.
  const grown = (from.bottom - from.top) / (leg.from.bottom - leg.from.top);
  const left = mix(from.left, to.left, at);
  const middle = mix(from.top + from.bottom, to.top + to.bottom, at) / 2;
  const scaleX = text
    ? mix(text.from * grown, text.to, at) / Math.max(text.from, text.to)
    : mix(from.right - from.left, to.right - to.left, at) / base.width;
  const scaleY = text ? scaleX : mix(from.bottom - from.top, to.bottom - to.top, at) / base.height;
  return {
    // A view scales about its centre.
    translateX: left + ((scaleX - 1) * base.width) / 2 + (leg.swing ?? 0) * Math.sin(Math.PI * at),
    translateY: middle - base.height / 2 - leg.lift * Math.sin(Math.PI * at),
    scaleX,
    scaleY,
    // The corner as seen, whatever the scale.
    borderRadius:
      cornerAt(
        at,
        {
          radius: leg.radius.from * grown,
          side: Math.min(from.right - from.left, from.bottom - from.top),
        },
        { radius: leg.radius.to, side: Math.min(to.right - to.left, to.bottom - to.top) },
      ) / Math.sqrt(scaleX * scaleY),
    opacity: mix(leg.opacity.from, to.opacity ?? leg.opacity.to, at),
  };
};
