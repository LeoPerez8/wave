import { useEffect, useRef, useState, type ComponentType } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { layoutDuration, timingConfig } from "./motionDuration";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

/** Crossfades a changed control glyph in place, keeping its button bounds and hit target steady. */
export function MotionGlyph({
  icon: Icon,
  size,
  color,
  strokeWidth,
}: IconProps & { icon: ComponentType<IconProps> }) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(1);
  const previous = useRef(Icon);
  const [outgoing, setOutgoing] = useState<ComponentType<IconProps> | null>(null);

  useEffect(() => {
    if (previous.current === Icon) {
      if (reduced) progress.set(1);
      return;
    }
    setOutgoing(previous.current);
    previous.current = Icon;
    const duration = reduced ? 0 : layoutDuration(180);
    progress.set(duration === 0 ? 1 : 0);
    if (duration > 0)
      progress.set(withTiming(1, { ...timingConfig(duration), easing: Easing.out(Easing.exp) }));
  }, [Icon, progress, reduced]);

  const incomingStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ scale: 0.86 + progress.get() * 0.14 }],
  }));
  const outgoingStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.get() }));

  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      {outgoing !== null && (
        <Animated.View style={[{ position: "absolute" }, outgoingStyle]}>
          {(() => {
            const Outgoing = outgoing;
            return <Outgoing size={size} color={color} strokeWidth={strokeWidth} />;
          })()}
        </Animated.View>
      )}
      <Animated.View style={incomingStyle}>
        <Icon size={size} color={color} strokeWidth={strokeWidth} />
      </Animated.View>
    </View>
  );
}
