import { View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";

import { Artwork } from "./Artwork";

type Props = {
  /**
   * Covers from Core's `playlistMosaic`: none, one, or four. Each a cached
   * artwork file, or a YT Music entry's cover address.
   */
  paths: readonly string[];
  size: number;
  /** Corner radius of the whole mosaic, clipped to it; square by default. */
  radius?: number | undefined;
};

/** Keep the address as a local lookup key even when YT Music is off. */
const uri = (path: string | undefined) => artworkUri(path, "original");

/**
 * A playlist's artwork: four album covers in a 2×2 square, butted together
 * with no gutter or frame, or a single cover when there are fewer than four.
 */
export function Mosaic({ paths, size, radius }: Props) {
  if (paths.length < 4)
    return (
      <Artwork
        identity={{ title: "", artist: "", isMosaic: true }}
        uri={uri(paths[0])}
        size={size}
        radius={radius}
        sharp
      />
    );
  const half = size / 2;
  return (
    <View
      accessibilityIgnoresInvertColors
      className="flex-row flex-wrap overflow-hidden"
      style={{ width: size, height: size, borderRadius: radius }}
    >
      {paths.slice(0, 4).map((path) => (
        <Artwork
          identity={{ title: "", artist: "", isMosaic: true }}
          key={path}
          uri={uri(path)}
          size={half}
          sharp
        />
      ))}
    </View>
  );
}
