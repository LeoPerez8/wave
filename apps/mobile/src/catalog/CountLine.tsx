import { CATALOG_SIZE } from "@/components/textVariants";
import { MotionSwap } from "@/motion/MotionSwap";
import { CountEnd } from "@/motion/rowPage";

import { CatalogLine } from "./CatalogLine";

/** A list's count, which fades to its new number, and takes in the one of the row that opened it. */
export function CountLine({ children }: { children: string }) {
  return (
    <CountEnd line={children} size={CATALOG_SIZE}>
      <MotionSwap swapKey={children} align="start">
        <CatalogLine>{children}</CatalogLine>
      </MotionSwap>
    </CountEnd>
  );
}
