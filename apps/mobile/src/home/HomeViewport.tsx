import { requireNativeView } from "expo";
import type { ViewProps } from "react-native";

import type { HomeViewportSnapshot } from "./homeViewport";

interface NativeProps extends ViewProps {
  snapshot: string;
}
const NativeHomeViewport = requireNativeView<NativeProps>("WaveNative", "HomeViewportView");

/** Internal performance experiment; callers must keep this behind the native Home switch. */
export function HomeViewport({
  snapshot,
  ...props
}: ViewProps & { snapshot: HomeViewportSnapshot }) {
  return <NativeHomeViewport {...props} snapshot={JSON.stringify(snapshot)} />;
}
