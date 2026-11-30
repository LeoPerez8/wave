/**
 * Home's gate hears the phone's verdict and the owner's touches (#1593): on a
 * phone judged weak by its own frame times, Home's work waits until the owner
 * stops navigating (Core's `homeWorkOpensAt`). The verdict is the measured one,
 * as for how hidden tabs are kept (#1557): the owner's Full glass doesn't change it.
 */
import { measuredVerdict } from "@/glass/phoneEffects";
import { fingerDown } from "@/lib/backgroundWork";
import { registerPerfMeta } from "@/perf/perf";

import { homeWork } from "./homeWork";

const weak = measuredVerdict()?.effects === "simple";

homeWork.quietWith({
  weak,
  now: () => performance.now(),
  schedule: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
  finger: fingerDown,
});

// A perf run records whether Home's work waited for quiet, how often and how long in all.
registerPerfMeta("homeWorkQuiet", () => {
  const { holds, heldMs } = homeWork.quietStats();
  return { weak, holds, heldMs: Math.round(heldMs) };
});
