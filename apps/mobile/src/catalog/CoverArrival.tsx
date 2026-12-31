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

/**
 * A picture taking the place of one that may still be fading in: at once, but told as a fade. With
 * none, expo-image 58 leaves the fade that is running on the view it puts the picture in, which
 * takes it to nothing (#3358).
 */
const AT_ONCE: ImageTransition = { duration: 1 };

const REMOTE = /^https?:/i;

/**
 * The fade of the picture at [uri] as it loads: a downloaded one's, and none for a kept file, which
 * takes over at once from the online cover at [replaced].
 */
export const loadFade = (uri: string, replaced?: string): ImageTransition | undefined =>
  REMOTE.test(uri)
    ? DOWNLOAD_FADE
    : replaced !== undefined && REMOTE.test(replaced)
      ? AT_ONCE
      : undefined;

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
  children: (fade: ImageTransition, loaded: () => void) => ReactNode;
}) {
  const [arrived, setArrived] = useState(false);
  return (
    <View style={{ width: size, height: size }}>
      {placeholder}
      <View style={StyleSheet.absoluteFill}>
        {children(arrived ? AT_ONCE : FADE, () => setArrived(true))}
      </View>
    </View>
  );
}
