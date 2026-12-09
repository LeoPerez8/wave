import { createContext, useContext } from "react";
import type { usePanGesture } from "react-native-gesture-handler";

/** A sheet's drag down, which closes it past a third of its height or on a fling. */
export type SheetDrag = ReturnType<typeof usePanGesture>;

/**
 * The drag of the sheet being drawn (`OverlayHost`), for its heading to take as its grabber
 * does; null on a floating card, which no drag closes.
 */
export const SheetDragContext = createContext<SheetDrag | null>(null);

/** The drag that closes the sheet this is drawn in, or null on a floating card. */
export const useSheetDrag = (): SheetDrag | null => useContext(SheetDragContext);
