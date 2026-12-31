import { sheetTap } from "@wave/core";
import { GestureStateManager, useManualGesture } from "react-native-gesture-handler";
import { useSharedValue, type SharedValue } from "react-native-reanimated";

type Options = {
  /** Off while a long-press menu owns the touch. */
  enabled?: boolean | SharedValue<boolean>;
  /** The press's long-press delay: a finger held this long is the long press's (ms). */
  longPressMs: number;
  /** The travel at which the surface's drags take the touch over (dp). */
  slop: number;
  /** A worklet, run on the UI thread at the lift of a tap. */
  onTap: () => void;
};

/**
 * For the press under a UI-thread tap: it takes the touch itself, never what it draws. The tap's
 * change can be drawn before JS hears the finger lift (the Queue slot's glyph, the mini player's
 * cover), and React Native drops the lift of a view that is gone: the press kept the touch, and
 * the next tap anywhere did nothing (#3358).
 */
export const UI_TAP_FACE = { pointerEvents: "box-only" } as const;

/**
 * Hears a tap on the UI thread, at the lift, without taking the touch: the press under it still
 * ([UI_TAP_FACE]) gets its touch, its feedback, its long press and its `onPress` (which then asks
 * `pressFollowsUiTap`), and the drags around it still take it over past their slop, which ends
 * this one (#1604). A tap gesture would cancel the press's touch at the lift, and with it the lift
 * the timing line counts from.
 */
export function useUiTap({ enabled = true, longPressMs, slop, onTap }: Options) {
  const pointer = useSharedValue(-1);
  const downAt = useSharedValue(0);
  const downX = useSharedValue(0);
  const downY = useSharedValue(0);
  return useManualGesture({
    enabled,
    onTouchesDown: (event) => {
      "worklet";
      const touch = event.changedTouches[0];
      // A second finger makes it something else.
      if (touch === undefined || event.allTouches.length > 1) {
        pointer.set(-1);
        return;
      }
      pointer.set(touch.id);
      downAt.set(performance.now());
      downX.set(touch.absoluteX);
      downY.set(touch.absoluteY);
    },
    onTouchesUp: (event) => {
      "worklet";
      const touch = event.changedTouches[0];
      const tracked = pointer.get();
      pointer.set(-1);
      // It never activates: done with this touch.
      GestureStateManager.fail(event.handlerTag);
      if (touch === undefined || touch.id !== tracked) return;
      const tapped = sheetTap({
        heldMs: performance.now() - downAt.get(),
        dx: touch.absoluteX - downX.get(),
        dy: touch.absoluteY - downY.get(),
        longPressMs,
        slop,
      });
      if (tapped) onTap();
    },
    onTouchesCancel: () => {
      "worklet";
      pointer.set(-1);
    },
  });
}
