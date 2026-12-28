import type { ComponentProps, ReactNode } from "react";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { DisclosureSection } from "@/components/DisclosureSection";
import { Text } from "@/components/Text";

type DisclosureProps = ComponentProps<typeof DisclosureSection>;
export type AccountToggle = Pick<DisclosureProps, "expanded" | "onToggle">;

/** Separate an open service's last note from the next header. */
export function AccountDisclosure({ children, ...props }: DisclosureProps) {
  return (
    <DisclosureSection {...props} accountHeader>
      <View className="pb-3">{children}</View>
      <Hairline />
    </DisclosureSection>
  );
}

/** A service's stable mark in Settings › Accounts. Its name remains the spoken label. */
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
