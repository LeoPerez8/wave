import { useMemo, useRef } from "react";
import { requireNativeView } from "expo";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

import type { HomeViewportSnapshot } from "./homeViewport";

interface NativeProps extends ViewProps {
  snapshot: string;
  onWindow: (event: NativeSyntheticEvent<{ first: number }>) => void;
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
  const encoded = useMemo(() => JSON.stringify(snapshot), [snapshot]);
  const section = snapshot.sections[0];
  const estimate = section?.height ?? (section?.presentation === "dj" ? 168 : 238);
  return (
    <NativeHomeViewport
      {...props}
      style={[props.style, { minHeight: section?.height ?? estimate }]}
      onWindow={({ nativeEvent }) => onFirst?.(nativeEvent.first)}
      snapshot={encoded}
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
