import type { ReactNode } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { SettingsRow } from "@/components/SettingsRow";
import { Text } from "@/components/Text";
import { useThemeColor } from "@/theme/useThemeColor";
import { DisclosureChevron } from "./DisclosureChevron";
import { Press } from "@/motion/Press";
import { MotionSwap } from "@/motion/MotionSwap";
import { MotionSlot } from "@/motion/MotionSlot";

/** A quiet, accessible disclosure used by account, folder and collaboration rows. */
export function DisclosureSection({
  title,
  detail,
  value,
  expanded,
  onToggle,
  children,
  indent = 0,
  action,
  leading,
  accountHeader = false,
}: {
  title: string;
  detail?: string;
  value?: string;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
  indent?: number;
  action?: ReactNode;
  leading?: ReactNode;
  /** Account headers keep their state beside the chevron, away from the title baseline. */
  accountHeader?: boolean;
}) {
  const secondary = useThemeColor("secondary");
  const chevron = <DisclosureChevron expanded={expanded} color={secondary} />;
  return (
    <View>
      <View className="flex-row items-center">
        <Press
          className="flex-1 justify-center"
          style={{ minHeight: grid.row }}
          accessibilityRole="button"
          accessibilityLabel={[title, detail, value].filter(Boolean).join(", ")}
          accessibilityState={{ expanded }}
          haptic="selection"
          onPress={onToggle}
        >
          {accountHeader ? (
            <View
              testID="account-header"
              className="flex-row items-center"
              style={{ minHeight: grid.row, gap: CELL * 1.5, paddingVertical: 5 }}
            >
              {leading}
              <View className="flex-1 justify-center" style={{ minWidth: 0 }}>
                <Text variant="body" weight={400}>
                  {title}
                </Text>
                {detail !== undefined && (
                  <Text variant="footnote" tone="secondary">
                    {detail}
                  </Text>
                )}
              </View>
              <View
                testID="account-status"
                className="flex-row items-center"
                style={{ flexShrink: 1, gap: CELL }}
              >
                <MotionSwap swapKey={value} align="end" style={{ flexShrink: 1 }}>
                  {value !== undefined && (
                    <Text
                      variant="footnote"
                      tone="secondary"
                      style={{ flexShrink: 1, textAlign: "right" }}
                    >
                      {value}
                    </Text>
                  )}
                </MotionSwap>
                {chevron}
              </View>
            </View>
          ) : (
            <SettingsRow
              padding={CELL}
              gap={CELL * 1.5}
              label={title}
              line={detail}
              value={value}
              animateValue
              leading={leading}
              trailing={chevron}
            />
          )}
        </Press>
        {action}
      </View>
      <Hairline />
      <MotionSlot>
        {expanded && (
          <View style={indent === 0 ? undefined : { paddingLeft: indent }}>{children}</View>
        )}
      </MotionSlot>
    </View>
  );
}
