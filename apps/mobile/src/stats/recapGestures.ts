import { useExclusiveGestures, useSimultaneousGestures } from "react-native-gesture-handler";

type RecapGesture = Parameters<typeof useExclusiveGestures>[number];

/** A hold can pause while the same touch's pan remains able to close the Recap. */
export const useRecapGestures = (hold: RecapGesture, drag: RecapGesture, tap: RecapGesture) =>
  useExclusiveGestures(useSimultaneousGestures(hold, drag), tap);
