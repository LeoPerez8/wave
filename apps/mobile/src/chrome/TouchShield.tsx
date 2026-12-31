import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";

import { handleHold } from "@/motion/handleHold";

/**
 * Keeps a touch on a floating bar from the gestures of what is under it. On Android, Gesture
 * Handler looks past a view with neither a gesture nor a background, and a glass bar has none:
 * holding the tab bar picked up the concert ticket behind it (#3349). This gesture catches the
 * touch and never activates, so the bar's own presses go on. Put it before the bar's content.
 */
export function TouchShield() {
  const gesture = usePanGesture({ minDistance: handleHold.minDistance });
  return (
    <GestureDetector gesture={gesture}>
      <View collapsable={false} style={StyleSheet.absoluteFill} />
    </GestureDetector>
  );
}
