import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { LiquidHost, type LiquidMix } from "./LiquidHost";

export const ORBIT_DURATION = 630;

export function LiquidPager({
  interval,
  children,
  durationMs,
}: {
  interval: number;
  children: ReactNode;
  durationMs: number;
}) {
  return LiquidHost && interval > 0 ? (
    <LiquidHost interval={interval} durationMs={durationMs}>
      {children}
    </LiquidHost>
  ) : (
    children
  );
}

interface Layer {
  identity: string;
  order?: number;
  children?: ReactNode;
}

interface Swap extends Layer {
  durationMs?: number;
  fill?: boolean;
  vertical?: boolean;
  undo?: boolean;
  subtle?: boolean;
  /** Changes at once. What it holds stays mounted as this turns on and off. */
  disabled?: boolean;
  /** The crossfade that brought [identity], which its change then follows instead of [durationMs]. */
  mix?: LiquidMix | undefined;
  /** Holds a mix's change where it is. */
  held?: boolean;
}

interface Frame {
  current: Layer;
  outgoing?: Layer & { key: number };
  backward?: boolean;
  sequence: number;
}

/** Move the mounted content into an inert layer for one reveal. Sequence numbers
 * keep late native completions from discarding a newer outgoing layer. */
export function LiquidSwap(props: Swap) {
  return LiquidHost ? <Layers {...props} /> : props.children;
}

function Layers(props: Swap) {
  const [frame, setFrame] = useState<Frame>({ current: props, sequence: 0 });
  const { current, outgoing, sequence } = frame;
  if (current.identity !== props.identity && !props.disabled) {
    // Retarget the moving edge in place. Only a return to its origin reverses it.
    const continuing = outgoing && outgoing.identity !== props.identity;
    setFrame({
      current: props,
      outgoing: continuing ? outgoing : { ...current, key: sequence },
      backward: outgoing
        ? continuing
          ? Boolean(frame.backward)
          : !frame.backward
        : // A mix always goes on, even from the last song back to the first.
          props.mix === undefined && (props.order ?? 0) < (current.order ?? 0),
      sequence: sequence + 1,
    });
  } else if (
    current.identity !== props.identity ||
    current.children !== props.children ||
    current.order !== props.order
  ) {
    setFrame({ ...frame, current: props });
  }
  const back = frame.backward;
  const direction = props.vertical ? (props.undo ? "down" : "up") : back ? "right" : "left";
  const Host = LiquidHost!;
  return (
    <Host
      style={props.fill ? { flex: 1 } : undefined}
      direction={direction}
      durationMs={props.durationMs ?? (props.subtle ? 470 : props.vertical ? 700 : ORBIT_DURATION)}
      sequence={sequence}
      subtle={props.subtle ?? false}
      mix={props.mix}
      held={props.mix !== undefined && props.held === true}
      onSettled={({ nativeEvent }) =>
        setFrame((latest) =>
          latest.sequence === nativeEvent.sequence
            ? { current: latest.current, sequence: latest.sequence }
            : latest,
        )
      }
    >
      {outgoing && (
        <View
          key={outgoing.key}
          collapsable={false}
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            ...(props.fill ? { bottom: 0 } : {}),
          }}
        >
          {outgoing.children}
        </View>
      )}
      <View key={sequence} collapsable={false} style={props.fill ? { flex: 1 } : undefined}>
        {current.children}
      </View>
    </Host>
  );
}
