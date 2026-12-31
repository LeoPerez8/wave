import { DISABLED_COVER_OPACITY, disabledTone } from "@wave/core";
import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";

import { Text } from "@/components/Text";
import { Press } from "@/motion/Press";

import { CheckSpace, useRowCheck } from "./CheckCell";
import { CELL, grid, twoLineRowHeight } from "./grid";
import { RankNumber } from "./RankNumber";

const UNAVAILABLE_PICTURE = { opacity: DISABLED_COVER_OPACITY } as const;

type Props = {
  title: string;
  detail: string;
  /** What a screen reader says for [detail], when it reads badly aloud ("5×"). */
  spokenDetail?: string | undefined;
  leading?: ReactNode;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  unavailable?: boolean | undefined;
  rank?: { readonly number: number; readonly top: boolean } | undefined;
  checked?: boolean | undefined;
  centerText?: boolean | undefined;
  tabularDetail?: boolean | undefined;
};

/** A selectable catalog row with shared disabled, ranking and two-line behavior. */
export function UnavailableRow({
  title,
  detail,
  spokenDetail = detail,
  leading,
  onPress,
  onLongPress,
  unavailable,
  rank,
  checked,
  centerText,
  tabularDetail,
}: Props) {
  const { fontScale } = useWindowDimensions();
  const selecting = checked !== undefined;
  const { check, beside } = useRowCheck(checked, title);
  return (
    <Press
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityLabel={`${title}, ${spokenDetail}`}
      accessibilityState={
        selecting ? { checked, disabled: unavailable } : { disabled: unavailable }
      }
      disabled={unavailable}
      onPress={onPress}
      onLongPress={onLongPress}
      haptic="selection"
      depth={0.015}
    >
      <Animated.View
        className="flex-row items-center"
        style={[{ height: twoLineRowHeight(fontScale), gap: CELL * 1.5 }, beside]}
      >
        {check && <CheckSpace check={check} />}
        {rank !== undefined && (
          <RankNumber rank={rank.number} top={rank.top && !unavailable} width={grid.rankCell} />
        )}
        {leading !== undefined && (
          <View style={unavailable ? UNAVAILABLE_PICTURE : undefined}>{leading}</View>
        )}
        <View className={`flex-1${centerText ? " justify-center" : ""}`}>
          <Text
            variant="subheadline"
            weight={500}
            tone={unavailable ? disabledTone("text") : "foreground"}
            numberOfLines={1}
          >
            {title}
          </Text>
          <Text variant="footnote" tone="secondary" tabular={tabularDetail} numberOfLines={1}>
            {detail}
          </Text>
        </View>
      </Animated.View>
    </Press>
  );
}
