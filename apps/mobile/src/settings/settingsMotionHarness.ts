import type { ReactTestInstance } from "react-test-renderer";
import { countingReanimated, stubModule } from "../perf/renderHarness.ts";

export const motionDevice = { reduced: false, focused: true };
Object.assign(globalThis, { __settingsMotion: motionDevice });

export const motionStubs = {
  "@/motion/motionDuration": import.meta.resolve("../motion/motionDuration.ts"),
  "@/motion/MotionSlot": import.meta.resolve("../motion/MotionSlot.tsx"),
  "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    import Animated from "${countingReanimated}";
    export default {...Animated,ScrollView:"scroll"};
    export const useReducedMotion = () => globalThis.__settingsMotion.reduced;
    export const LayoutAnimationConfig = ({ children }) => children;
  `),
  "expo-router": stubModule(
    "export const useIsFocused = () => globalThis.__settingsMotion.focused;",
  ),
};

export function resize(root: ReactTestInstance, height: number) {
  const frame = root.find(
    (node) => typeof node.type === "string" && typeof node.props.onLayout === "function",
  );
  frame.props.onLayout({ nativeEvent: { layout: { height } } });
}
