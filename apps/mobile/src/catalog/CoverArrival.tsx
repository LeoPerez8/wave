import { MOTION_MS } from "@wave/core";
import type { ImageTransition } from "expo-image";
import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

/**
 * Android runs an image's fade itself, following its animation scale: at zero the picture is simply
 * there. A picture already on the phone draws at once (#1556), so only a download's fades.
 */
const FADE: ImageTransition = { duration: MOTION_MS.tabSwitch };
const DOWNLOAD_FADE: ImageTransition = { ...FADE, skipOnCacheHit: "all" };

/** The fade of the picture at [uri] as it loads: a downloaded one's, and none for a kept file. */
export const loadFade = (uri: string): ImageTransition | undefined =>
  /^https?:/i.test(uri) ? DOWNLOAD_FADE : undefined;

/**
 * A picture found for something already on screen without one (`useArrival`): it fades in over the
 * placeholder it takes the place of. [children] draws it with the fade while it hasn't loaded, and
 * calls back once it has.
 */
export function CoverArrival({
  placeholder,
  size,
  children,
}: {
  placeholder: ReactNode;
  size: number;
  children: (fade: ImageTransition | undefined, loaded: () => void) => ReactNode;
}) {
  const [arrived, setArrived] = useState(false);
  return (
    <View style={{ width: size, height: size }}>
      {placeholder}
      <View style={StyleSheet.absoluteFill}>
        {children(arrived ? undefined : FADE, () => setArrived(true))}
      </View>
    </View>
  );
}
