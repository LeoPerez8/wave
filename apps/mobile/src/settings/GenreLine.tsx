import { MOTION_MS } from "@wave/core";
import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type RefObject,
} from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { PlainText, Text } from "@/components/Text";
import { useScreenSight } from "@/lib/screenSight";
import { inWindow, measureRectNow } from "@/motion/measureRect";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { SLOT_OVERFLOW } from "@/motion/slotOverflow";

/** The old genre is struck through first; the new one starts writing before the line is done. */
const STRUCK = 0.45;
const WRITES = 0.35;

interface Words {
  readonly before: string;
  /** With what joins it to the old one. */
  readonly after: string;
  readonly artist: string;
}

/**
 * An Updated Genres row's line: the old genre struck through, the new one, the artist. One that
 * [justWritten] plays the change; [undone] plays it back from where it is, then calls [onUndone].
 * An undo that couldn't be written plays forwards again.
 */
export function GenreLine({
  undone,
  justWritten,
  onUndone,
  ...words
}: Words & { undone: boolean; justWritten: boolean; onUndone: () => void }) {
  const [move, setMove] = useState({ undone, on: justWritten });
  if (move.undone !== undone) setMove({ undone, on: true });
  // Undone, the line stays as it was before the change while its row leaves.
  const land = () => (undone ? onUndone() : setMove({ undone, on: false }));
  if (move.on || undone) return <MovingLine {...words} undone={undone} land={land} />;
  return (
    <Text verbatim numberOfLines={2} variant="footnote" tone="secondary">
      <PlainText verbatim className="line-through">
        {words.before}
      </PlainText>
      {words.after}
      {words.artist}
    </Text>
  );
}

const widthOf = (view: RefObject<ComponentRef<typeof View> | null>): number | undefined => {
  const rect = measureRectNow(view.current);
  return rect && rect.right - rect.left;
};

/** The line in parts while it moves. Longer than one line, or out of sight, it lands at once. */
function MovingLine({
  before,
  after,
  artist,
  undone,
  land,
}: Words & { undone: boolean; land: () => void }) {
  const reduced = useReducedMotion();
  const sight = useScreenSight();
  const { width, height } = useWindowDimensions();
  const [from] = useState(undone ? 1 : 0);
  const written = useSharedValue(from);
  /** The new genre's own width, once measured. */
  const room = useSharedValue(0);
  const line = useRef<ComponentRef<typeof View>>(null);
  const oldGenre = useRef<ComponentRef<typeof View>>(null);
  const newGenre = useRef<ComponentRef<typeof View>>(null);
  const credit = useRef<ComponentRef<typeof View>>(null);
  const landed = useEffectEvent(land);

  useLayoutEffect(() => {
    const rect = measureRectNow(line.current);
    const parts = [widthOf(oldGenre), widthOf(newGenre), widthOf(credit)];
    const [, added] = parts;
    const fits =
      rect !== undefined &&
      parts.reduce<number>((sum, part) => sum + (part ?? 0), 0) <= rect.right - rect.left + 1;
    if (reduced || !sight.visible() || !inWindow(rect, width, height) || !fits || !added) {
      landed();
      return;
    }
    room.set(added);
    const to = undone ? 0 : 1;
    const duration = motionDuration(MOTION_MS.genreRewrite) * Math.abs(to - written.get());
    // A row that arrives fades in before its genre is corrected.
    const wait = !undone && written.get() === 0 ? motionDuration(MOTION_MS.tabSwitch) : 0;
    const move = withTiming(to, timingConfig(duration));
    written.set(wait > 0 ? withDelay(wait, move) : move);
    const timer = setTimeout(() => landed(), wait + duration);
    return () => clearTimeout(timer);
  }, [undone, reduced, sight, width, height, room, written]);

  const strike = useAnimatedStyle(() => ({
    transform: [{ scaleX: Math.min(1, written.get() / STRUCK) }],
  }));
  const opening = useAnimatedStyle(() => {
    const open = Math.max(0, (written.get() - WRITES) / (1 - WRITES));
    // Unmeasured, it is closed or as wide as its words.
    if (room.get() === 0) return { width: open === 0 ? 0 : undefined };
    return { width: open * room.get() };
  });
  return (
    <View ref={line} style={styles.row}>
      <View ref={oldGenre} style={styles.part}>
        <Part>{before}</Part>
        <Animated.View className="bg-secondary" style={[styles.strike, strike]} />
      </View>
      <Animated.View style={[styles.row, styles.part, opening]}>
        <View ref={newGenre} style={styles.part}>
          <Part>{after}</Part>
        </View>
      </Animated.View>
      <View ref={credit} style={styles.part}>
        <Part>{artist}</Part>
      </View>
    </View>
  );
}

function Part({ children }: { children: string }) {
  return (
    <Text verbatim numberOfLines={1} variant="footnote" tone="secondary">
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  // A "scroll" row gives its parts all the width they ask for, as `slotOverflow` explains.
  row: { flexDirection: "row", overflow: SLOT_OVERFLOW },
  part: { flexShrink: 0 },
  strike: {
    position: "absolute",
    left: 0,
    right: 0,
    top: "52%",
    height: 1,
    transformOrigin: "left",
  },
});
