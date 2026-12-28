import type { ReactNode } from "react";
import { View } from "react-native";

import { Text } from "@/components/Text";

/** A service's stable mark in Settings â€º Accounts; its name remains the spoken label. */
export function AccountServiceMark({ children }: { children: ReactNode }) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      className="items-center justify-center rounded-full bg-fill"
      style={{ width: 36, height: 36 }}
    >
      {typeof children === "string" ? (
        <Text variant="body" weight={600} tone="secondary">
          {children}
        </Text>
      ) : (
        children
      )}
    </View>
  );
}
