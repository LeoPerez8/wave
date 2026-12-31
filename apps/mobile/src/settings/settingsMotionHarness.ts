import type { ReactTestInstance } from "react-test-renderer";
import { countingReanimated, stubModule } from "../perf/renderHarness.ts";

export const motionDevice = { reduced: false, focused: true, inSight: true };
Object.assign(globalThis, { __settingsMotion: motionDevice });

export const motionStubs = {
  "@/motion/motionDuration": import.meta.resolve("../motion/motionDuration.ts"),
  "@/motion/MotionSlot": import.meta.resolve("../motion/MotionSlot.tsx"),
  "@/motion/MotionRow": import.meta.resolve("../motion/MotionRow.tsx"),
  "@/songs/useRowMotion": stubModule(
    "export const useRowMotion = (rows, listKey) => ({ rows, wrap: row => row, slide: undefined, listKey });",
  ),
  "@/lib/screenSight": stubModule(`
    const sight = { visible: () => globalThis.__settingsMotion.inSight, subscribe: () => () => {} };
    export const useScreenSight = () => sight;
  `),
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
  // The outermost slot: those inside it have their own.
  const [frame] = root.findAll(
    (node) => typeof node.type === "string" && typeof node.props.onLayout === "function",
  );
  frame!.props.onLayout({ nativeEvent: { layout: { height } } });
}
