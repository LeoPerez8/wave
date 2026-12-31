import { MOTION_MS, type SpineLayout } from "@wave/core";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";

import { keyframes } from "@/motion/keyframes";
import { motionDuration, useReducedMotion } from "@/motion/motionDuration";

import { CELL } from "./grid";
import { gatheredPlaces } from "./spineGather";
import { SPINE_PLACE_WIDTH, SpineWord } from "./SpineWord";

interface Shown {
  readonly layout: SpineLayout;
  readonly labels: readonly (string | null)[];
}

const placesOf = (layout: SpineLayout): string => layout.slots.map((slot) => slot.letter).join();

/**
 * Round a spine's words ([children]): when another order changes its places (letters into months or
 * years), the old ones gather where the new ones then show. Extra views exist only meanwhile.
 */
export function SpineChange({ layout, labels, children }: Shown & { children: ReactNode }) {
  const reduced = useReducedMotion();
  const [state, setState] = useState<{ now: Shown; old: Shown | null }>({
    now: { layout, labels },
    old: null,
  });
  const { now, old } = state;
  if (now.layout !== layout || now.labels !== labels) {
    const changed =
      !reduced && now.layout.slots.length > 0 && placesOf(now.layout) !== placesOf(layout);
    setState({ now: { layout, labels }, old: changed ? now : old });
  }
  const ms = motionDuration(MOTION_MS.skipOut + MOTION_MS.tabSwitch);
  useLayoutEffect(() => {
    if (old === null) return;
    const timer = setTimeout(() => setState((latest) => ({ ...latest, old: null })), ms);
    return () => clearTimeout(timer);
  }, [old, ms]);
  return (
    <>
      <Animated.View
        style={
          old === null
            ? undefined
            : keyframes(
                {
                  "0%": { opacity: 0 },
                  "60%": { opacity: 0 },
                  "85%": { opacity: 1 },
                  "100%": { opacity: 1 },
                },
                ms,
              )
        }
      >
        {children}
      </Animated.View>
      {old === null ? null : (
        <View pointerEvents="none" className="absolute inset-0">
          {gatheredPlaces(old.layout, layout).map(({ index, top, by }) => {
            const label = old.labels[index];
            return label == null ? null : (
              <Animated.View
                key={index}
                className="absolute items-center justify-center"
                style={[
                  {
                    top: CELL + top,
                    height: old.layout.slotHeight,
                    width: SPINE_PLACE_WIDTH,
                    // The rail's words are centred on its right half.
                    right: CELL * 1.5 - SPINE_PLACE_WIDTH / 2,
                  },
                  keyframes(
                    {
                      "0%": { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
                      "55%": { opacity: 1 },
                      "80%": { opacity: 0, transform: [{ translateY: by }, { scale: 0.7 }] },
                      "100%": { opacity: 0, transform: [{ translateY: by }, { scale: 0.7 }] },
                    },
                    ms,
                  ),
                ]}
              >
                <SpineWord>{label}</SpineWord>
              </Animated.View>
            );
          })}
        </View>
      )}
    </>
  );
}
