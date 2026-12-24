import { createContext, useContext } from "react";
import { usePanGesture } from "react-native-gesture-handler";

/**
 * A sheet's drag up to expand or down to close. The pan's
 * config, which every place that drags the sheet makes its own gesture from (a gesture is
 * attached to one detector only), all moving one sheet.
 */
export type SheetDrag = Parameters<typeof usePanGesture>[0];

/**
 * The drag of the sheet being drawn (`OverlayHost`), for its heading and list to take as its grabber
 * does; null on a floating card, which no drag closes.
 */
export const SheetDragContext = createContext<SheetDrag | null>(null);

const NO_DRAG: SheetDrag = { enabled: false };

/**
 * A gesture of its own that drags the sheet this is drawn in, or null on a floating card. Its
 * config is the sheet's, so it moves the same sheet as the grabber's does.
 */
export const useSheetDrag = (): ReturnType<typeof usePanGesture> | null => {
  const drag = useContext(SheetDragContext);
  const gesture = usePanGesture(drag ?? NO_DRAG);
  return drag === null ? null : gesture;
};

/** A menu reports its extra rows to the shell, which also owns its handle and heading. */
export const SheetExpansionContext = createContext<{
  register: (available: boolean) => void;
  expanded: boolean;
  reveal: import("react-native-reanimated").SharedValue<number>;
  travel: import("react-native-reanimated").SharedValue<number>;
  /** Whether the menu's list is scrolled off its top. */
  scrolled: import("react-native-reanimated").SharedValue<boolean>;
} | null>(null);
