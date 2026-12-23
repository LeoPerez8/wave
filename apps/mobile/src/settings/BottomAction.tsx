import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";

import { SECTION_GAP } from "./SettingsPage";

/** A list's bottom padding: its last row scrolls clear of the Look preview bar floating there. */
export const useListBottomRoom = (): number => SECTION_GAP + usePreviewBarRoom();

/** The action fixed under a list on the page's ground, clear of the Look preview bar. */
export function BottomAction({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const previewBarRoom = usePreviewBarRoom();
  return (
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
  );
}
