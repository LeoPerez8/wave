import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON, MOTION_MS, RADIUS, type PlaylistMarkCell } from "@wave/core";
import { useCallback, useLayoutEffect, useState, type ComponentRef, type Ref } from "react";
import { useWindowDimensions, View, type PressableProps } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { rowIcon } from "@/components/rowIcon";
import { Text } from "@/components/Text";

import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { MotionHighlight } from "@/motion/MotionHighlight";
import { MotionSwap } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import { CheckSpace, useRowCheck } from "./CheckCell";
import { CELL, twoLineRowHeight } from "./grid";
import { Mosaic } from "./Mosaic";

const RowCheck = rowIcon(IconCheck);

type Props = {
  name: string;
  /** The quiet second line: the song count, or Add to Playlist's mark. */
  detail: string;
  /** Mosaic thumbnails (none, one or four). */
  paths: readonly string[];
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  /**
   * In selection mode, whether the row is checked: it shows a leading check
   * cell. Undefined outside selection mode.
   */
  checked?: boolean | undefined;
  /**
   * The right cell (Add to Playlist's mark): a quiet check when the tap adds
   * nothing new, or what it adds ("+5"). Absent, the row has no right cell.
   */
  trailing?: PlaylistMarkCell | undefined;
  /** What screen readers read after the name, when it says more than [detail] ("adds 5"). */
  spokenDetail?: string | undefined;
  /** A song is going into it: the row is pointed out, and its mosaic takes the cover once `landed`. */
  landing?: { readonly landed: boolean } | undefined;
  /** Its mosaic, where the cover goes. */
  mosaicRef?: Ref<ComponentRef<typeof View>> | undefined;
  /** Actions for screen readers beyond a tap and a long press (Move up, Move down). */
  accessibilityActions?: PressableProps["accessibilityActions"];
  onAccessibilityAction?: PressableProps["onAccessibilityAction"];
};

const MOSAIC = CELL * 5;

/** The mosaic taking a cover in: the same pictures over it swell once and are gone. */
function MosaicGulp({ name, paths }: { name: string; paths: readonly string[] }) {
  const scale = useSharedValue(1);
  const [over, setOver] = useState(false);
  const land = useCallback(() => setOver(true), []);
  useLayoutEffect(() => {
    const half = motionDuration(MOTION_MS.tap);
    scale.set(
      withSequence(withTiming(1.12, timingConfig(half)), withTiming(1, timingConfig(half))),
    );
    const timer = setTimeout(land, half * 2);
    return () => clearTimeout(timer);
  }, [scale, land]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  if (over) return null;
  return (
    <Animated.View pointerEvents="none" style={[{ position: "absolute" }, style]}>
      <Mosaic owner={name} paths={paths} size={MOSAIC} radius={RADIUS.badge} />
    </Animated.View>
  );
}

/** A playlist in a list: its mosaic as a 40dp thumbnail, the name over a graphite count. */
export function PlaylistEntry({
  name,
  detail,
  paths,
  onPress,
  onLongPress,
  checked,
  trailing,
  spokenDetail,
  landing,
  mosaicRef,
  accessibilityActions,
  onAccessibilityAction,
}: Props) {
  const selecting = checked !== undefined;
  const { check, beside } = useRowCheck(checked, name);
  const { fontScale } = useWindowDimensions();
  const [secondary] = useThemeColor(["secondary"]);
  return (
    <Press
      verbatim
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityLabel={`${name}, ${spokenDetail ?? detail}`}
      accessibilityState={selecting ? { checked } : undefined}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      haptic="selection"
      depth={0.015}
    >
      <MotionHighlight run={landing && 1} owner={name} />
      <View
        className="flex-row items-center"
        // A mark's line ("3 of 8 already here") wraps at large text rather than lose its end. No
        // padding of its own: until it wraps, a marked row is as tall as the count's row it
        // replaces, so the marks arriving don't move the card.
        style={
          trailing === undefined
            ? { height: twoLineRowHeight(fontScale), gap: CELL * 1.5 }
            : { minHeight: twoLineRowHeight(fontScale), gap: CELL * 1.5 }
        }
      >
        <Animated.View
          className="flex-1 flex-row items-center"
          style={[{ gap: CELL * 1.5 }, beside]}
        >
          {check && <CheckSpace check={check} />}
          <View ref={mosaicRef} collapsable={mosaicRef === undefined}>
            <Mosaic owner={name} paths={paths} size={MOSAIC} radius={RADIUS.badge} />
            {landing?.landed && <MosaicGulp name={name} paths={paths} />}
          </View>
          <View className="flex-1">
            <Text verbatim variant="subheadline" weight={500} numberOfLines={1}>
              {name}
            </Text>
            <MotionSwap swapKey={detail} owner={name} wraps>
              <Text
                variant="footnote"
                tone="secondary"
                tabular
                numberOfLines={trailing === undefined ? 1 : 2}
              >
                {detail}
              </Text>
            </MotionSwap>
          </View>
        </Animated.View>
        <MotionSwap
          swapKey={trailing && (trailing.kind === "check" ? "check" : trailing.text)}
          owner={name}
          align="end"
        >
          {trailing !== undefined && (
            <View className="items-end justify-center" style={{ paddingLeft: CELL }}>
              {trailing.kind === "check" ? (
                <RowCheck
                  size={ICON.small.size}
                  color={secondary}
                  strokeWidth={ICON.small.stroke}
                />
              ) : (
                <Text variant="footnote" tone="secondary" tabular numberOfLines={1}>
                  {trailing.text}
                </Text>
              )}
            </View>
          )}
        </MotionSwap>
      </View>
    </Press>
  );
}
