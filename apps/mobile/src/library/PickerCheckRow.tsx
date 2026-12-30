import type { ReactNode } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Press } from "@/motion/Press";
import { CheckCell } from "@/catalog/CheckCell";

/** Shared accessible row frame for the two YouTube Music import pickers. */
export function PickerCheckRow({
  checked,
  label,
  onPress,
  children,
  verbatim = false,
}: {
  checked: boolean;
  label: string;
  onPress: () => void;
  children: ReactNode;
  verbatim?: boolean;
}) {
  return (
    <Press
      verbatim={verbatim}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={onPress}
      haptic="selection"
    >
      <View
        className="flex-row items-center"
        style={{
          minHeight: grid.row + CELL,
          paddingLeft: grid.margin - CELL,
          paddingRight: grid.margin,
          gap: CELL * 1.5,
        }}
      >
        <CheckCell checked={checked} />
        {children}
      </View>
    </Press>
  );
}
