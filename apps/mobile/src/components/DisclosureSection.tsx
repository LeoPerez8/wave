import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import { MOTION_MS } from "@wave/core";
import { useEffect, type ReactNode } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { SettingsRow } from "@/components/SettingsRow";
import { Text } from "@/components/Text";
import { useThemeColor } from "@/theme/useThemeColor";
import { Press } from "@/motion/Press";
import { MotionSwap } from "@/motion/MotionSwap";
import { MotionSlot } from "@/motion/MotionSlot";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";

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
  const reduced = useReducedMotion();
  const rotation = useSharedValue(expanded ? 1 : 0);
  useEffect(() => {
    rotation.set(
      withTiming(expanded ? 1 : 0, {
        ...timingConfig(reduced ? 0 : motionDuration(MOTION_MS.tabSwitch)),
        easing: Easing.out(Easing.cubic),
      }),
    );
  }, [expanded, reduced, rotation]);
  const arrow = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.get() * 180}deg` }] }));
  const chevron = (
    <Animated.View style={arrow}>
      <IconChevronDown size={20} color={secondary} strokeWidth={1.5} />
    </Animated.View>
  );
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
