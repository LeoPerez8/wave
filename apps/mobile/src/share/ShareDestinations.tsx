import { ICON, MOTION_MS } from "@wave/core";
import { useEffect, type ComponentType, type ReactNode } from "react";
import { ActivityIndicator, ScrollView, useWindowDimensions, View } from "react-native";

import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { Crossfade } from "@/motion/Crossfade";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { MotionSwap } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import { destinationAt } from "./shareArrival";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

/**
 * One place a share can go: Save image, More, Instagram Stories, WhatsApp,
 * and a song's link options (Copy Link, Spotify, YT Music).
 */
export interface ShareDestination {
  readonly key: string;
  readonly label: string;
  readonly icon: ComponentType<IconProps>;
  readonly onPress: () => void;
  /** This one alone can't be pressed (a link option with no link). */
  readonly disabled?: boolean;
  /** A spinner in place of the icon while what it shares loads. */
  readonly loading?: boolean;
  /** Why it's disabled ("Offline", "No Match"), under its label. */
  readonly note?: string | null;
}

/** A destination's round button, its icon in ink on the fill. */
const BUTTON = CELL * 7;

/** Two Footnote lines (18dp each) at the standard font size: room for any label. */
const LABEL_LINES = 36;
const NOTE_LINE = 18;

/** A destination in its place along the row's arrival. */
function Arriving({
  index,
  arrival,
  children,
}: {
  index: number;
  arrival: SharedValue<number> | undefined;
  children: ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    if (arrival === undefined) return { opacity: 1, transform: [{ translateY: 0 }] };
    const { opacity, y } = destinationAt(arrival.get(), index);
    return { opacity, transform: [{ translateY: y }] };
  });
  return <Animated.View style={style}>{children}</Animated.View>;
}

/**
 * The row of destinations under a share preview, in the order given (the
 * caller puts app destinations first, as Spotify does), centred, scrolling
 * sideways when they don't fit. `disabled` while an image is on its way, so
 * one tap sends one image. Hidden, keeping its height, until the phone's apps are [known]; [arrival]
 * is the flight the destinations rise one after another with.
 */
export function ShareDestinations({
  destinations,
  disabled = false,
  known = true,
  arrival,
}: {
  destinations: readonly ShareDestination[];
  disabled?: boolean;
  known?: boolean;
  arrival?: SharedValue<number> | undefined;
}) {
  const reduced = useReducedMotion();
  const answer = useSharedValue(known ? 1 : 0);
  useEffect(() => {
    if (known)
      answer.set(
        reduced ? 1 : withTiming(1, timingConfig(motionDuration(MOTION_MS.tileCrossfade))),
      );
  }, [known, reduced, answer]);
  const answered = useAnimatedStyle(() => ({ opacity: answer.get() }));
  const foreground = useThemeColor("foreground");
  const tertiary = useThemeColor("tertiary");
  // The label box grows with the font size, so one-line and two-line labels start at the
  // same top and a two-line label never spills over its note.
  const { fontScale } = useWindowDimensions();
  return (
    <Animated.View style={answered}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          gap: CELL * 3,
          paddingHorizontal: CELL * 3,
        }}
      >
        {destinations.map(({ key, label, icon: Icon, onPress, ...own }, index) => {
          const loading = own.loading === true;
          const off = disabled || own.disabled === true || loading;
          const note = own.note ?? null;
          return (
            <Arriving key={key} index={index} arrival={arrival}>
              <Press
                accessibilityRole="button"
                accessibilityLabel={note === null ? label : `${label}, ${note}`}
                accessibilityState={{ disabled: off, busy: loading }}
                disabled={off}
                onPress={onPress}
                haptic="selection"
                depth={0.06}
                className="items-center"
                style={{ width: BUTTON + CELL * 3, gap: CELL }}
              >
                <View
                  className="items-center justify-center rounded-full bg-fill"
                  style={{ width: BUTTON, height: BUTTON }}
                >
                  <Crossfade swapKey={loading ? "loading" : "ready"}>
                    {loading ? (
                      <ActivityIndicator size="small" color={tertiary} />
                    ) : (
                      <Icon
                        size={ICON.button.size}
                        color={off ? tertiary : foreground}
                        strokeWidth={ICON.button.stroke}
                      />
                    )}
                  </Crossfade>
                </View>
                <View style={{ alignSelf: "stretch" }}>
                  <View style={{ minHeight: LABEL_LINES * fontScale }}>
                    <Text
                      numberOfLines={2}
                      variant="footnote"
                      tone="foreground"
                      className="text-center"
                    >
                      {label}
                    </Text>
                  </View>
                  {/* A destination that can have a note keeps its line, so one coming moves nothing. */}
                  {own.note !== undefined && (
                    <View style={{ minHeight: NOTE_LINE * fontScale }}>
                      <MotionSwap swapKey={note ?? undefined} wraps>
                        {note !== null && (
                          <Text
                            numberOfLines={1}
                            variant="footnote"
                            tone="secondary"
                            className="text-center"
                          >
                            {note}
                          </Text>
                        )}
                      </MotionSwap>
                    </View>
                  )}
                </View>
              </Press>
            </Arriving>
          );
        })}
      </ScrollView>
    </Animated.View>
  );
}
