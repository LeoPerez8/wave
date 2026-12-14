import { requireNativeView } from "expo";
import type { ViewProps } from "react-native";
import { createAnimatedComponent, useAnimatedProps } from "react-native-reanimated";
import { shownOnUi, coveredOnUi } from "./uiTabSwitch";

const Surface = createAnimatedComponent(
  requireNativeView<ViewProps & { presented?: boolean }>("WaveNative", "TabSurface"),
);

export function NativeTabSurface({
  name,
  attached,
  focused,
  ...props
}: ViewProps & { name: string; attached: boolean; focused: boolean }) {
  const animatedProps = useAnimatedProps(() => ({
    presented: attached ? shownOnUi(name) : focused && !coveredOnUi(name),
  }));
  return <Surface {...props} animatedProps={animatedProps} />;
}
