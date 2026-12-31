import { MOTION_MS } from "@wave/core";
import type { ReactNode } from "react";

import { Crossfade } from "@/motion/Crossfade";

/** A Library Health list's page: it fades in if the count ends ([read]) with the page already open. */
export function HealthListBody({ read, children }: { read: boolean; children: ReactNode }) {
  return (
    <Crossfade
      swapKey={read ? "read" : "counting"}
      duration={MOTION_MS.tabSwitch}
      style={{ flex: 1 }}
    >
      {children}
    </Crossfade>
  );
}
