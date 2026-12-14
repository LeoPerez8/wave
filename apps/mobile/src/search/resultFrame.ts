import { startTransition, useLayoutEffect, useState } from "react";

import { useScreenSight } from "@/lib/screenSight";

/**
 * Show a query's first Library answer immediately. Later answers for that query share
 * one frame, so two arrivals never build two lists before either can be painted.
 * Leaving Search cancels the frame. A return takes the latest answers together.
 */
export const useResultFrame = <T extends { readonly query: string }>(
  answer: T,
  ranking = false,
): T => {
  const sight = useScreenSight();
  const [shown, setShown] = useState(answer);
  const [pending] = useState(() => {
    let frame: number | null = null;
    let latest = answer;
    let published = answer;
    const cancel = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    };
    const schedule = (visible: boolean) => {
      if (!visible) return cancel();
      if (frame !== null || latest === published) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        published = latest;
        const next = latest;
        startTransition(() => setShown(next));
      });
    };
    return {
      schedule,
      cancel,
      update(next: T, visible: boolean) {
        latest = next;
        if (next.query !== published.query) {
          cancel();
          published = next;
          setShown(next);
        } else schedule(visible);
      },
    };
  });
  useLayoutEffect(() => {
    const stop = sight.subscribe(pending.schedule);
    return () => {
      stop();
      pending.cancel();
    };
  }, [pending, sight]);
  useLayoutEffect(() => {
    if (ranking) pending.cancel();
    else pending.update(answer, sight.visible());
  }, [answer, pending, sight, ranking]);
  if (ranking && shown.query.trim()) return shown;
  return shown.query === answer.query ? shown : answer;
};
