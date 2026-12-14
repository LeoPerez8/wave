import { requireNativeView } from "expo";
import type { ViewProps } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import Animated, { createAnimatedComponent, useAnimatedProps } from "react-native-reanimated";
import type { ComponentProps } from "react";

const Surface = createAnimatedComponent(
  requireNativeView<
    ViewProps & {
      presented?: boolean;
      handlesBack?: boolean;
      onSurfaceBack?: (event: object) => void;
    }
  >("WaveNative", "TabSurface"),
);

/** A real WaveNative surface whose visibility follows a UI-thread shared value. */
export function NativeVisibilitySurface({
  value,
  boundary,
  relation,
  style,
  ...props
}: Omit<ComponentProps<typeof Surface>, "animatedProps" | "style"> & {
  readonly style?: ComponentProps<typeof Animated.View>["style"];
  readonly value: SharedValue<number>;
  readonly boundary: number | SharedValue<number>;
  readonly relation: "below" | "above";
}) {
  const animatedProps = useAnimatedProps(() => ({
    presented:
      relation === "below"
        ? value.get() < (typeof boundary === "number" ? boundary : boundary.get())
        : value.get() > (typeof boundary === "number" ? boundary : boundary.get()),
  }));
  return (
    <Surface
      {...props}
      style={style as ComponentProps<typeof Surface>["style"]}
      animatedProps={animatedProps}
    />
  );
}
