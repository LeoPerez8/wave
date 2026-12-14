import { useRef, useState } from "react";
import { requireNativeView } from "expo";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

import type { HomeViewportSnapshot } from "./homeViewport";

interface NativeProps extends ViewProps {
  snapshot: string;
  onContentHeight: (event: NativeSyntheticEvent<{ height: number; first?: number }>) => void;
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
  onFirst,
  onAction,
  ...props
}: ViewProps & {
  snapshot: HomeViewportSnapshot;
  onFirst?: ((first: number) => void) | undefined;
  onAction?: (event: HomeViewportNativeAction) => void;
}) {
  const lastAction = useRef(0);
  const [height, setHeight] = useState<number>();
  const section = snapshot.sections[0];
  const estimate = section?.height ?? (section?.presentation === "dj" ? 168 : 238);
  return (
    <NativeHomeViewport
      {...props}
      style={[props.style, { height: section?.height ?? height ?? estimate }]}
      onContentHeight={({ nativeEvent }) => {
        if (nativeEvent.height > 0) setHeight(nativeEvent.height);
        if (nativeEvent.first !== undefined) onFirst?.(nativeEvent.first);
      }}
      snapshot={JSON.stringify(snapshot)}
      onAction={({ nativeEvent }) => {
        if (
          nativeEvent.revision !== snapshot.revision ||
          nativeEvent.requestId <= lastAction.current
        )
          return;
        lastAction.current = nativeEvent.requestId;
        onAction?.(nativeEvent);
      }}
    />
  );
}
