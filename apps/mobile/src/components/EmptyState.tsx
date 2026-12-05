import type { ComponentType, ReactNode } from "react";
import { View } from "react-native";

import { useThemeColor } from "@/theme/useThemeColor";

import { Text } from "./Text";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

type Props = {
  icon: ComponentType<IconProps>;
  title: string;
  message: string;
  /** An action under the message, such as a TextButton. */
  action?: ReactNode;
};

export function EmptyState({ icon: Icon, title, message, action }: Props) {
  const tertiary = useThemeColor("tertiary");
  return (
    <View className="items-center gap-2 pt-24" style={{ paddingHorizontal: 16 }}>
      <Icon size={40} color={tertiary} strokeWidth={1.25} />
      <Text variant="title3" className="mt-3 text-center">
        {title}
      </Text>
      <Text variant="subheadline" tone="secondary" className="text-center">
        {message}
      </Text>
      {action}
    </View>
  );
}
