import { useContext } from "react";
import { View } from "react-native";

import { Glass } from "@/glass/Glass";
import { GlassTakenContext } from "@/selection/selectionTravel";

/**
 * A floating pill's glass. The [lowest] pill's hides, but is kept, while the selection bar's stands
 * in its place: two glasses there would blur each other.
 */
export function ChromeGlass({
  backdropId,
  cornerRadius,
  lowest,
}: {
  backdropId: string;
  cornerRadius: number;
  lowest: boolean;
}) {
  const hidden = useContext(GlassTakenContext) && lowest;
  return (
    <View pointerEvents="none" className="absolute inset-0" style={{ opacity: hidden ? 0 : 1 }}>
      <Glass backdropId={backdropId} cornerRadius={cornerRadius} />
    </View>
  );
}
