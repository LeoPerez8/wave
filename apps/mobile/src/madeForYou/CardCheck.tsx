import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON } from "@wave/core";

import { MotionMark, usePresence } from "@/motion/MotionPresence";

/** A card's row's check, fading in and out as the choice moves; the row keeps its room. */
export function CardCheck({ shown, color }: { shown: boolean; color: string }) {
  const at = usePresence(undefined, shown);
  return (
    at && (
      <MotionMark at={at}>
        <IconCheck size={ICON.button.size} color={color} strokeWidth={ICON.button.stroke} />
      </MotionMark>
    )
  );
}
