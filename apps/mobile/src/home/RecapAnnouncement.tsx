import { MOTION_MS, recapId, resolveSkipSwipe, RETURN_SPRINGS, type RecapPeriod } from "@wave/core";
import { useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { CELL, grid } from "@/catalog/grid";
import { useBounceSpring } from "@/motion/bounce";
import { MotionSlot } from "@/motion/MotionSlot";
import { dismissRecap } from "@/stats/dismissedRecaps";
import { RecapCard } from "@/stats/RecapEntry";
import { SECTION_GAP } from "./homeOpening";

export function HomeRecap({
  period,
  initialOffset = 0,
}: {
  period: RecapPeriod | null;
  initialOffset?: number;
}) {
  const [gone, setGone] = useState<string | null>(null);
  const id = period && recapId(period);
  // The next shelf brings its own gap. Collapse that too, leaving one cell under the title.
  return (
    <View style={{ marginTop: CELL, marginBottom: -SECTION_GAP }}>
      {/* A slot of its own per Recap: only a dismissal moves its height, never a card arriving. */}
      <MotionSlot key={id}>
        {period !== null && id !== gone && (
          <Announcement
            key={id}
            period={period}
            initialOffset={initialOffset}
            onGone={() => setGone(id)}
          />
        )}
      </MotionSlot>
    </View>
  );
}

function Announcement({
  period,
  initialOffset,
  onGone,
}: {
  period: RecapPeriod;
  initialOffset: number;
  onGone: () => void;
}) {
  const { width } = useWindowDimensions();
  const offset = useSharedValue(initialOffset);
  const spring = useBounceSpring(RETURN_SPRINGS.miniPlayer);
  const leaving = useRef(false);
  const finish = (translationX: number, velocityX: number, canceled: boolean) => {
    if (leaving.current) return;
    if (canceled || !resolveSkipSwipe({ translationX, velocityX, width })) {
      offset.set(withSpring(0, spring));
      return;
    }
    leaving.current = true;
    dismissRecap(period);
    offset.set(
      withTiming(Math.sign(translationX) * width, { duration: MOTION_MS.rowRemoval }, () => {
        "worklet";
        scheduleOnRN(onGone);
      }),
    );
  };
  const pan = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-10, 10],
    onUpdate: (event) => {
      "worklet";
      offset.set(event.translationX);
    },
    onDeactivate: (event) => {
      "worklet";
      scheduleOnRN(finish, event.translationX, event.velocityX, event.canceled);
    },
  });
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.get() }],
    opacity: 1 - Math.min(1, Math.abs(offset.get()) / width) * 0.6,
  }));
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[{ paddingHorizontal: grid.margin, marginBottom: SECTION_GAP }, slide]}>
        <RecapCard period={period} onDismiss={() => finish(width, 0, false)} />
      </Animated.View>
    </GestureDetector>
  );
}
