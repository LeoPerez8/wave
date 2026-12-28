import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import IconChevronUp from "@tabler/icons-react-native/IconChevronUp";
import type { ReactNode } from "react";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { SettingsRow } from "@/components/SettingsRow";
import { useThemeColor } from "@/theme/useThemeColor";
import { Press } from "@/motion/Press";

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
}) {
  const secondary = useThemeColor("secondary");
  const Chevron = expanded ? IconChevronUp : IconChevronDown;
  return (
    <View>
      <View className="flex-row items-center">
        <Press
          className="flex-1"
          accessibilityRole="button"
          accessibilityLabel={[title, detail, value].filter(Boolean).join(", ")}
          accessibilityState={{ expanded }}
          haptic="selection"
          onPress={onToggle}
        >
          <SettingsRow
            label={title}
            line={detail}
            value={value}
            leading={leading}
            trailing={<Chevron size={20} color={secondary} strokeWidth={1.5} />}
          />
        </Press>
        {action}
      </View>
      <Hairline />
      {expanded && (
        <View style={indent === 0 ? undefined : { paddingLeft: indent }}>{children}</View>
      )}
    </View>
  );
}
