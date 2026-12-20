import { ICON } from "@wave/core";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { SwitchPress } from "@/components/SwitchPress";
import { Text } from "@/components/Text";
import type { ActionIcon } from "@/playback/actionIcons";
import { useThemeColor } from "@/theme/useThemeColor";

/**
 * A card's switch row: an optional icon (a menu's rows have one), the label with a line under it
 * where one says why it can't switch, and the switch in Core's switch tokens. The whole row
 * toggles it; screen readers hear one switch with its state.
 */
export function CardSwitchRow({
  icon: Icon,
  label,
  line,
  value,
  onValueChange,
  disabled = false,
  divider = true,
}: {
  icon?: ActionIcon | undefined;
  label: string;
  line?: string | undefined;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  divider?: boolean;
}) {
  const tone = useThemeColor("foreground");
  return (
    <SwitchPress
      label={label}
      line={line}
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
    >
      {(control) => (
        <>
          <View
            className="flex-row items-center"
            style={{ minHeight: grid.row, gap: CELL * 1.5, opacity: disabled ? 0.5 : 1 }}
          >
            {Icon !== undefined && (
              <Icon size={ICON.menu.size} color={tone} strokeWidth={ICON.menu.stroke} />
            )}
            <View className="flex-1" style={{ paddingVertical: CELL / 2 }}>
              <Text variant="body">{label}</Text>
              {line !== undefined && (
                <Text variant="footnote" tone="secondary">
                  {line}
                </Text>
              )}
            </View>
            {control}
          </View>
          {divider && (
            <View
              pointerEvents="none"
              style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
            >
              <Hairline />
            </View>
          )}
        </>
      )}
    </SwitchPress>
  );
}
