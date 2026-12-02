import { useExclusiveGestures } from "react-native-gesture-handler";

type RecapGesture = Parameters<typeof useExclusiveGestures>[number];

/** Gives the hold first chance to recognize; a pending pan would otherwise block it. */
export const useRecapGestures = (hold: RecapGesture, drag: RecapGesture, tap: RecapGesture) =>
  useExclusiveGestures(hold, drag, tap);
