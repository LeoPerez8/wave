import { MotionSwap } from "@/motion/MotionSwap";

import { CatalogLine } from "./CatalogLine";

/** A list's count, which fades to its new number. */
export function CountLine({ children }: { children: string }) {
  return (
    <MotionSwap swapKey={children} align="start">
      <CatalogLine>{children}</CatalogLine>
    </MotionSwap>
  );
}
