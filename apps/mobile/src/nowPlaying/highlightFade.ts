import type { GeniusHighlight, GeniusPlacement } from "@wave/core";
import { useEffect, useState } from "react";

import { useReducedMotion } from "@/motion/motionDuration";
import { arrivingFade, leavingFade, swapDuration } from "@/motion/swapFade";

/** A line's backdrops on their way in or out, drawn by themselves behind its words. */
export interface HighlightGlow {
  readonly highlights: readonly GeniusHighlight[];
  readonly fade: ReturnType<typeof arrivingFade>;
  /** Whether the words will hold them: until the fade ends, they don't. */
  readonly arriving: boolean;
}

interface Run {
  readonly shown: GeniusPlacement | null;
  readonly glows: ReadonlyMap<number, HighlightGlow>;
}

const NONE: ReadonlyMap<number, HighlightGlow> = new Map();

/** Whether a line at [place] in the lyrics shows with them scrolled to [top] in a view [height] tall. */
export const lineInSight = (
  place: { readonly y: number; readonly height: number } | undefined,
  top: number,
  height: number,
): boolean => place !== undefined && place.y + place.height > top && place.y < top + height;

/**
 * Genius's backdrops coming to lyrics already on screen, or leaving them, in one fade the lines
 * [inSight] share. The words are never drawn again for it, and every other line just has them.
 */
export function useHighlightFade(
  shown: GeniusPlacement | null,
  moving: boolean,
  inSight: (line: number) => boolean,
): ReadonlyMap<number, HighlightGlow> {
  const still = useReducedMotion() || !moving;
  const [run, setRun] = useState<Run>({ shown, glows: NONE });
  if (run.shown !== shown) {
    const placed = shown ?? run.shown;
    const glows = new Map<number, HighlightGlow>();
    if (!still && placed !== null && (shown === null) !== (run.shown === null)) {
      const arriving = shown !== null;
      const fade = arriving ? arrivingFade("covers") : leavingFade("uncovers", 1);
      placed.lines.forEach((highlights, line) => {
        if (highlights.length > 0 && inSight(line)) glows.set(line, { highlights, fade, arriving });
      });
    }
    setRun({ shown, glows: glows.size === 0 ? NONE : glows });
  }
  const { glows } = run;
  useEffect(() => {
    if (glows.size === 0) return;
    const timer = setTimeout(
      () => setRun((now) => (now.glows === glows ? { ...now, glows: NONE } : now)),
      swapDuration(),
    );
    return () => clearTimeout(timer);
  }, [glows]);
  return glows;
}
