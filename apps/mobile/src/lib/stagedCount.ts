import { startTransition, useEffect, useEffectEvent, useState } from "react";

import type { StageHold, StagePlace } from "./stageHold";

/**
 * How many of a page's sections are mounted now, following a plan of
 * cumulative counts per frame (Core's `stagedMounts`, #1355): the first count
 * in the first frame, then one stage a frame until the page is whole. A plan
 * that grows mounts its new sections in the next frame; a stage reached stays
 * reached, so what was drawn isn't taken away. While [held], the page stays at
 * the stage it reached (Home holds its lower sections until its first content
 * is drawn, #1487).
 *
 * With a [hold], each stage renders in a transition, which a touch interrupts, and waits while the
 * hold says so of the place [next] gives for what is mounted (#3443).
 */
export const useStagedCount = (
  plan: readonly number[],
  held = false,
  hold?: StageHold,
  next?: (mounted: number) => StagePlace,
): number => {
  const [stage, setStage] = useState(0);
  const last = plan.length - 1;
  const current = Math.min(stage, last);
  const mounted = plan[current] ?? 0;
  const waits = useEffectEvent(
    () => hold !== undefined && next !== undefined && hold.holds(next(mounted)),
  );
  useEffect(() => {
    if (held || current >= last) return;
    let frame: number | undefined;
    let taken = false;
    const ask = () => {
      if (taken || frame !== undefined || waits()) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        // A finger may have landed since the frame was asked for: its lift asks again.
        if (waits()) return;
        taken = true;
        if (hold === undefined) setStage(current + 1);
        else startTransition(() => setStage(current + 1));
      });
    };
    ask();
    const stop = hold?.subscribe(ask);
    return () => {
      stop?.();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [current, last, held, hold]);
  return mounted;
};
