import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { MotionSlot } from "@/motion/MotionSlot";

import { SECTION_GAP } from "./SettingsPage";

/** A list's bottom padding: its last row scrolls clear of the Look preview bar floating there. */
export const useListBottomRoom = (): number => SECTION_GAP + usePreviewBarRoom();

/**
 * The action fixed under a list on the page's ground, clear of the Look preview bar. Keep it
 * mounted and pass no [children] to put it away: the list takes its room as it goes.
 */
export function BottomAction({
  children,
  swapKey,
}: {
  children: ReactNode;
  swapKey?: string | undefined;
}) {
  const insets = useSafeAreaInsets();
  const previewBarRoom = usePreviewBarRoom();
  return (
    <MotionSlot swapKey={swapKey}>
      {children != null && children !== false && (
        <View
          className="bg-background"
          style={{
            paddingHorizontal: grid.margin,
            paddingTop: CELL,
            paddingBottom: insets.bottom + previewBarRoom + CELL * 2,
          }}
        >
          {children}
        </View>
      )}
    </MotionSlot>
  );
}
