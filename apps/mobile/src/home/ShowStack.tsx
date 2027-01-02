import { RADIUS } from "@wave/core";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import {
  layoutDuration,
  motionDuration,
  useReducedMotion,
  timingConfig,
} from "@/motion/motionDuration";
import { useThemeColor } from "@/theme/useThemeColor";

import { PILE } from "./showTicket";

type ReturnTrip = { index: number; from: number };
const FRONT = -1.6;
const SECOND = 6;
const THIRD = -8;
const LIFT = 16;

// A swipe preserves the focused wrapper. Removing the ticket itself dismisses it.
function dismissTicket() {
  "worklet";
  const config = timingConfig(layoutDuration(270));
  return {
    initialValues: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
    animations: {
      opacity: withTiming(0, config),
      transform: [{ translateY: withTiming(-46, config) }, { scale: withTiming(0.8, config) }],
    },
  };
}

/** Finish the turn on release. Only the moving artwork waits for the animation. */
export function ShowStack({
  size,
  heightDelta,
  width,
  onSentBack,
  children,
}: {
  size: number;
  /** Told each ticket sent to the back, once its turn is drawn. */
  onSentBack: (index: number) => void;
  heightDelta: SharedValue<number>;
  width: number;
  children: (index: number, next: () => void, front: boolean) => ReactNode;
}) {
  const reduced = useReducedMotion();
  const [{ turns, trips, lift }, setDeck] = useState({
    turns: 0,
    trips: [] as ReturnTrip[],
    lift: 0,
  });
  const cursor = turns % size;
  // Swipes can share a render, so each turn since the last one drawn is told.
  const told = useRef(0);
  useEffect(() => {
    for (; told.current < turns; told.current++) onSentBack(told.current % size);
  }, [turns, size, onSentBack]);
  const offset = useSharedValue(0);
  const settling = useSharedValue(0);
  const currentHeight = useSharedValue(0);
  const nextHeight = useSharedValue(0);
  useLayoutEffect(() => () => heightDelta.set(0), [heightDelta]);
  const difference = () => {
    "worklet";
    return currentHeight.get() && nextHeight.get() ? nextHeight.get() - currentHeight.get() : 0;
  };
  const advance = useCallback(
    (from: number) => {
      setDeck((deck) => {
        const turns = deck.turns + 1;
        const cursor = turns % size;
        // Never duplicate the new front, even if swipes lap a small stack.
        const trips = from
          ? [...deck.trips, { index: deck.turns % size, from }].filter((t) => t.index !== cursor)
          : [];
        return { turns, trips, lift: from ? Math.max(0, 1 - Math.abs(from) / width) : 0 };
      });
    },
    [size, width],
  );
  const next = useCallback(() => advance(0), [advance]);
  const landed = useCallback((trip: ReturnTrip) => {
    setDeck((deck) => ({ ...deck, trips: deck.trips.filter((t) => t !== trip) }));
  }, []);
  useLayoutEffect(() => {
    offset.set(0);
    settling.set(lift);
    if (lift) settling.set(withTiming(0, timingConfig(motionDuration(340))));
  }, [cursor, lift, offset, settling]);
  const pan = usePanGesture({
    enabled: size > 1,
    activeOffsetX: [-8, 8],
    failOffsetY: [-10, 10],
    onUpdate: (event) => {
      "worklet";
      if (!reduced) {
        offset.set(event.translationX);
        heightDelta.set(difference() * Math.min(1, Math.abs(event.translationX) / width));
      }
    },
    onDeactivate: (event) => {
      "worklet";
      if (event.canceled || Math.abs(event.translationX) < width * 0.13) {
        if (!reduced) {
          heightDelta.set(withTiming(0, timingConfig(160)));
          offset.set(withTiming(0, timingConfig(160)));
        }
        return;
      }
      if (!reduced) heightDelta.set(difference());
      scheduleOnRN(advance, reduced ? 0 : event.translationX);
    },
  });
  const count = Math.min(size, 3);
  const front = useAnimatedStyle(() => {
    const x = offset.get();
    const depth = settling.get();
    return {
      zIndex: 3,
      transform: [
        { translateX: x },
        { translateY: -LIFT * depth - Math.abs(x) * 0.07 },
        { rotate: `${count === 1 ? 0 : FRONT + depth * (SECOND - FRONT) + (x / width) * 16}deg` },
        { scale: 1 - depth * 0.037 },
      ],
    };
  });
  return (
    <GestureDetector gesture={pan}>
      <View
        style={{
          width,
          paddingTop: count > 1 ? PILE.top : 0,
          paddingBottom: count > 1 ? PILE.bottom : 0,
        }}
      >
        {trips.map((trip) => (
          <ReturningTicket
            key={trip.index}
            trip={trip}
            width={width}
            layer={(trip.index - cursor + size) % size}
            offset={offset}
            settling={settling}
            landed={landed}
          >
            {children(trip.index, next, false)}
          </ReturningTicket>
        ))}
        {Array.from({ length: count }, (_, i) => {
          const layer = count - 1 - i;
          const index = (cursor + layer) % size;
          // Keep the front link in place when its contents change so TalkBack retains focus.
          return layer === 0 ? (
            <Animated.View
              key={layer}
              onLayout={(e) => currentHeight.set(e.nativeEvent.layout.height)}
              style={front}
              exiting={reduced ? undefined : dismissTicket}
            >
              {children(index, next, true)}
            </Animated.View>
          ) : (
            <BackTicket
              nextHeight={nextHeight}
              key={layer}
              layer={layer}
              returning={trips.some((t) => t.index === index)}
              settling={settling}
              width={width}
              offset={offset}
            >
              {children(index, next, false)}
            </BackTicket>
          );
        })}
      </View>
    </GestureDetector>
  );
}

// The visible copies and their returning counterparts must meet at the same
// pose, including when a new drag is in progress at the instant of landing.
function rearPose(layer: number, lift: number, settling: number) {
  "worklet";
  const depth = layer === 1 ? settling * (1 - lift) : 0;
  return {
    y: layer === 1 ? -LIFT * (1 - lift) - 6 * depth : -22 + 6 * lift,
    scale: layer === 1 ? 0.963 + 0.037 * lift - 0.023 * depth : 0.94 + 0.023 * lift,
    tilt:
      layer === 1
        ? SECOND + (FRONT - SECOND) * lift + (THIRD - SECOND) * depth
        : THIRD + (SECOND - THIRD) * lift,
    shade: (layer - lift) * 0.14,
  };
}

/** Each rear ticket moves forward one position as the top one leaves. */
function BackTicket({
  layer,
  nextHeight,
  returning,
  settling,
  width,
  offset,
  children,
}: {
  layer: number;
  nextHeight: SharedValue<number>;
  returning: boolean;
  settling: SharedValue<number>;
  width: number;
  offset: SharedValue<number>;
  children: ReactNode;
}) {
  const ground = useThemeColor("background");
  const progress = () => {
    "worklet";
    return Math.min(1, Math.abs(offset.get()) / width);
  };
  const position = useAnimatedStyle(() => {
    const { y, scale, tilt } = rearPose(layer, progress(), settling.get());
    return {
      opacity: returning ? 0 : 1,
      zIndex: 3 - layer,
      transform: [
        { translateY: y },
        { scaleX: scale },
        { scaleY: scale },
        { rotate: `${tilt}deg` },
      ],
    };
  });
  const shade = useAnimatedStyle(() => ({
    opacity: rearPose(layer, progress(), settling.get()).shade,
  }));
  return (
    <Animated.View
      onLayout={layer === 1 ? (e) => nextHeight.set(e.nativeEvent.layout.height) : undefined}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          top: PILE.top,
          left: 0,
          overflow: "hidden",
          borderRadius: RADIUS.recap,
          width,
          backgroundColor: ground,
        },
        position,
      ]}
    >
      {children}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: ground }, shade]} />
    </Animated.View>
  );
}

function ReturningTicket({
  trip,
  width,
  layer,
  offset,
  settling,
  landed,
  children,
}: {
  trip: ReturnTrip;
  width: number;
  layer: number;
  offset: SharedValue<number>;
  settling: SharedValue<number>;
  landed: (trip: ReturnTrip) => void;
  children: ReactNode;
}) {
  const ground = useThemeColor("background");
  const progress = useSharedValue(0);
  // Keep the trip identity on JS. A worklet would copy the object on its way back.
  const finish = useCallback(() => landed(trip), [landed, trip]);
  useLayoutEffect(() => {
    progress.set(
      withTiming(1, timingConfig(motionDuration(740)), (finished) => {
        if (finished) scheduleOnRN(finish);
      }),
    );
  }, [progress, finish]);
  const style = useAnimatedStyle(() => {
    const t = progress.get();
    const out = t < 0.4;
    const dir = Math.sign(trip.from);
    const apex = dir * (width + 40);
    const phase = out ? t / 0.4 : (t - 0.4) / 0.6;
    const p = out ? 1 - (1 - phase) ** 2 : phase * phase * (3 - 2 * phase);
    const target = rearPose(
      Math.min(2, layer),
      Math.min(1, Math.abs(offset.get()) / width),
      settling.get(),
    );
    const tilt = out ? FRONT + (trip.from / width) * 16 : dir * 15;
    return {
      zIndex: out ? 4 : Math.max(0, 3 - layer),
      opacity: layer > 2 && !out ? Math.min(1, (1 - p) * 6) : 1,
      transform: [
        { translateX: out ? trip.from + (apex - trip.from) * p : apex * (1 - p) },
        {
          translateY: out
            ? -Math.abs(trip.from) * 0.07 * (1 - p) - 30 * p
            : -30 + (30 + target.y) * p - 26 * Math.sin(Math.PI * p),
        },
        { rotate: `${tilt + ((out ? dir * 15 : target.tilt) - tilt) * p}deg` },
        { scale: out ? 1 - 0.05 * p : 0.95 + (target.scale - 0.95) * p },
      ],
    };
  });
  const shade = useAnimatedStyle(() => {
    const target = rearPose(
      Math.min(2, layer),
      Math.min(1, Math.abs(offset.get()) / width),
      settling.get(),
    );
    return { opacity: Math.max(0, (progress.get() - 0.4) / 0.6) * target.shade };
  });
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          top: PILE.top,
          width,
          borderRadius: RADIUS.recap,
          overflow: "hidden",
        },
        style,
      ]}
    >
      {children}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: ground }, shade]} />
    </Animated.View>
  );
}
