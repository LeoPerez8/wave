import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconRefresh from "@tabler/icons-react-native/IconRefresh";
import { ICON, MOTION_MS, type RepairLabel as Label } from "@wave/core";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useScreenSight } from "@/lib/screenSight";
import { everyWhileInSight } from "@/lib/sight";
import { useLocalisation } from "@/localisation/localisation";
import { MotionBar } from "@/motion/MotionBar";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { MotionSwap, MotionTint } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

const HEIGHT = CELL * 3.5;
/** Over and under it, so the target is 48 tall. */
const TARGET = { paddingTop: CELL / 2, paddingBottom: CELL * 2 };
/** How far each swing of the shake goes, ending where it was. */
const SWINGS = [-5, 5, -3, 3, 0];

const LOOK = {
  queued: { ground: "fill", tone: "secondary", icon: null },
  fixing: { ground: "fill", tone: "foreground", icon: null },
  done: { ground: "accent", tone: "onAccent", icon: IconCheck },
  left: { ground: "fill", tone: "secondary", icon: IconRefresh },
  failed: { ground: "fill", tone: "destructive", icon: IconRefresh },
} as const;

/** The time now, a second at a time while [ticking] in sight. */
const useSeconds = (ticking: boolean): number => {
  const sight = useScreenSight();
  const [now, setNow] = useState(Date.now);
  useEffect(
    () => (ticking ? everyWhileInSight(sight, 1000, () => setNow(Date.now())) : undefined),
    [ticking, sight],
  );
  return now;
};

/** Shakes once as [failed] turns true; one first drawn failed is still. */
const useShake = (failed: boolean) => {
  const reduced = useReducedMotion();
  const aside = useSharedValue(0);
  const was = useRef(failed);
  useEffect(() => {
    const starts = failed && !was.current;
    was.current = failed;
    if (!starts || reduced) return;
    const swing = timingConfig(motionDuration(MOTION_MS.repairShake) / SWINGS.length);
    aside.set(withSequence(...SWINGS.map((x) => withTiming(x, swing))));
  }, [failed, reduced, aside]);
  return useAnimatedStyle(() => ({ transform: [{ translateX: aside.get() }] }));
};

/**
 * The label on a Library Health row while Wave repairs it: it fills with the songs done, turns
 * green with none left, grey with what wasn't found and red after a real failure, when it shakes.
 * A tap on the last two tries again ([onRetry], null when it can't). [read] gives the label at a
 * time.
 */
export function RepairLabel({
  read,
  onRetry,
}: {
  read: (now: number) => Label | null;
  onRetry: (() => void) | null;
}) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const [ticking, setTicking] = useState(false);
  const label = read(useSeconds(ticking));
  const fixing = label?.kind === "fixing";
  // One waiting its turn counts too, or its time would jump as its turn came.
  const timed = fixing || label?.kind === "queued";
  if (ticking !== timed) setTicking(timed);
  const shake = useShake(label?.kind === "failed");
  const [fill, accent, secondary, onAccent, destructive] = useThemeColor([
    "fill",
    "accent",
    "secondary",
    "on-accent",
    "destructive",
  ]);
  if (label === null) return null;
  const { ground, tone, icon: Icon } = LOOK[label.kind];
  const ink = { onAccent, secondary, destructive, foreground: secondary }[tone];
  const height = HEIGHT * Math.max(1, fontScale);
  const retry = label.kind === "left" || label.kind === "failed" ? onRetry : null;
  const colour = ground === "accent" ? accent : fill;
  return (
    <Press
      style={[TARGET, { alignSelf: "flex-start" }]}
      accessibilityRole={retry === null ? undefined : "button"}
      accessibilityLabel={label.text}
      accessibilityHint={strings.libraryHealth.repair.tryAgain}
      // The row itself says a label that can't be tapped.
      importantForAccessibility={retry === null ? "no-hide-descendants" : "yes"}
      disabled={retry === null}
      onPress={() => retry?.()}
      haptic="selection"
    >
      <Animated.View
        className="justify-center overflow-hidden rounded-full"
        style={[{ height, backgroundColor: colour }, shake]}
      >
        <MotionTint color={colour} swapKey={ground} />
        <View style={[StyleSheet.absoluteFill, { opacity: 0.3 }]}>
          <MotionBar
            fraction={ground === "fill" && !fixing ? 0 : label.fraction}
            height={height}
            track=""
          />
        </View>
        <View style={{ paddingHorizontal: CELL * 1.5 }}>
          <MotionSwap swapKey={label.kind} hug>
            <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
              {Icon !== null && (
                <Icon size={ICON.caption.size} strokeWidth={ICON.caption.stroke} color={ink} />
              )}
              <Text variant="footnote" weight={500} tabular tone={tone}>
                {label.text}
              </Text>
            </View>
          </MotionSwap>
        </View>
      </Animated.View>
    </Press>
  );
}
