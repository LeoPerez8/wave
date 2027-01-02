import { useEffect, useState } from "react";

import { whenFree } from "@/lib/backgroundWork";
import { onMemoryWarning } from "../lib/memoryWarnings.ts";
import { COLD_PANES, createWarmPanes, type WarmPanes } from "./warmPanes.ts";

/** Which of the Queue and Related stay mounted while hidden (`warmPanes.ts`). */
export const useWarmPanes = (shown: boolean, settled: boolean): WarmPanes => {
  const [warm, setWarm] = useState(COLD_PANES);
  const [panes] = useState(() =>
    createWarmPanes({
      changed: setWarm,
      free: (run) => whenFree(run, "Related panel"),
      schedule: (run, ms) => {
        const timer = setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
      onMemoryWarning,
    }),
  );
  useEffect(() => () => panes.dispose(), [panes]);
  useEffect(() => {
    if (shown && settled) panes.send({ type: "settled" });
    else panes.send({ type: shown ? "shown" : "hidden" });
  }, [panes, shown, settled]);
  return warm;
};
