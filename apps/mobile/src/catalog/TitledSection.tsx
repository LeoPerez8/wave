import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";

import { TextButton } from "@/components/TextButton";

import { CELL } from "./grid";

/** A section of a scrolling screen (Home, Stats, an artist): its catalog line, an optional action, then its content. */
export function TitledSection({
  title,
  action,
  control,
  selecting = false,
  status,
  first = false,
  children,
}: {
  title: string;
  action?: { label: string; onPress: () => void };
  /** A control of its own in the action's place (Discover's settings icon), when it has no action. */
  control?: ReactNode;
  /** Home hides section controls while its items are being selected. */
  selecting?: boolean;
  /**
   * A quiet line after the title for what the section is doing ("Updating…"
   * while mixes rebuild), read out as it changes; absent for none.
   */
  status?: string | undefined;
  /** The first section sits closer to the large title. */
  first?: boolean;
  children: ReactNode;
}) {
  const { fontScale } = useWindowDimensions();
  const actionLineHeight = 26 * Math.max(1, fontScale);
  return (
    <View style={{ marginTop: first ? CELL : CELL * 5, gap: CELL * 1.5 }}>
      {/* A button beside the title centres on its line, so a ▷ taller than the line doesn't rise above it. */}
      <View className="flex-row items-center justify-between" style={{ minHeight: CELL * 2 }}>
        <View className="flex-1 flex-row items-end" style={{ gap: CELL }}>
          <Text
            variant="title3"
            weight={500}
            numberOfLines={1}
            accessibilityRole="header"
            className="shrink"
          >
            {title}
          </Text>
          {status !== undefined && (
            <Text
              variant="footnote"
              tone="secondary"
              numberOfLines={1}
              accessibilityLiveRegion="polite"
            >
              {status}
            </Text>
          )}
        </View>
        {action !== undefined && !selecting ? (
          <TextButton
            label={action.label}
            tone="secondary"
            onPress={action.onPress}
            hitSlop={{ top: CELL * 2, bottom: CELL * 2 }}
            labelProps={{ style: { lineHeight: actionLineHeight } }}
            style={{ minHeight: actionLineHeight, height: actionLineHeight, minWidth: CELL * 6 }}
          />
        ) : selecting ? null : (
          control
        )}
      </View>
      {children}
    </View>
  );
}
