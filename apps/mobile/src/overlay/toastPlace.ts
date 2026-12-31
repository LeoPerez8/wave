import type { OverlayRect } from "@wave/core";
import { createContext } from "react";

import type { Measurable } from "@/motion/measureRect";

/**
 * Where a part of the toast's icon rests, though the toast is still coming in: what flies into it
 * lands there. Undefined outside a toast.
 */
export const ToastPlace = createContext<
  ((node: Measurable | null) => OverlayRect | undefined) | undefined
>(undefined);
