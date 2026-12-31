import { useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";

import { measureRectNow } from "@/motion/measureRect";
import { useReducedMotion } from "@/motion/motionDuration";
import { arrivingFade, leavingFade } from "@/motion/swapFade";

/**
 * What stands under a list's rows (its skeletons, a quiet line) handing over to what takes its
 * place. Rows that arrive push the list's foot down, or take it away while they mount: the old foot
 * fades out in the [head], which stays, over the place where it stood.
 *
 * [mark] says which content [foot] is, undefined for none. Give one that depends on the rows over
 * it their count too, since they move it.
 */
export function useFootSwap(mark: string | undefined, foot: ReactNode, head: ReactNode) {
  const top = useRef<ComponentRef<typeof View>>(null);
  const place = useRef<ComponentRef<typeof View>>(null);
  const reduced = useReducedMotion();
  const drawn = useRef(foot);
  useLayoutEffect(() => {
    drawn.current = foot;
  });
  const [swap, setSwap] = useState<{
    mark: string | undefined;
    id: number;
    left: { readonly node: ReactNode; readonly under: number } | undefined;
  }>({ mark, id: 0, left: undefined });
  if (swap.mark !== mark) {
    // As the last commit drew them: read now, the old foot is faded in the commit that takes it away.
    // oxlint-disable-next-line react-hooks/refs
    const [over, stood] = [measureRectNow(top.current), measureRectNow(place.current)];
    const left =
      reduced || over === undefined || stood === undefined
        ? undefined
        : // oxlint-disable-next-line react-hooks/refs
          { node: drawn.current, under: stood.top - over.bottom };
    setSwap({ mark, id: swap.id + 1, left });
  }
  const { id, left } = swap;
  return {
    head: (
      <View ref={top} collapsable={false}>
        {head}
        {left !== undefined && (
          <Animated.View
            key={id}
            entering={leavingFade("handsOver", 1)}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              top: "100%",
              left: 0,
              right: 0,
              marginTop: left.under,
              opacity: 0,
            }}
          >
            {left.node}
          </Animated.View>
        )}
      </View>
    ),
    foot:
      mark === undefined ? null : (
        <Animated.View
          key={id}
          ref={place}
          collapsable={false}
          entering={id === 0 || reduced ? undefined : arrivingFade("handsOver")}
        >
          {foot}
        </Animated.View>
      ),
  };
}
