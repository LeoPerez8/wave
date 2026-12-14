import { requireNativeView } from "expo";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

import type { HomeViewportSnapshot } from "./homeViewport";

interface NativeProps extends ViewProps {
  snapshot: string;
  onAction?: (event: NativeSyntheticEvent<HomeViewportNativeAction>) => void;
}
const NativeHomeViewport = requireNativeView<NativeProps>("WaveNative", "HomeViewportView");

export interface HomeViewportNativeAction {
  readonly requestId: number;
  readonly revision: number;
  readonly cardId: string;
  readonly action: string;
}

/** A revisioned native shelf whose actions return through the host's event boundary. */
export function HomeViewport({
  snapshot,
  onAction,
  ...props
}: ViewProps & {
  snapshot: HomeViewportSnapshot;
  onAction?: (event: HomeViewportNativeAction) => void;
}) {
  return (
    <NativeHomeViewport
      {...props}
      snapshot={JSON.stringify(snapshot)}
      onAction={onAction === undefined ? undefined : (event) => onAction(event.nativeEvent)}
    />
  );
}
