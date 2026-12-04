import { View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { useYtMusicEnabled } from "@/settings/ytMusic";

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

/** Local artwork stays available while YT Music is off; remote covers follow its switch. */
const uri = (path: string | undefined, ytMusic: boolean): string | undefined =>
  path !== undefined && (!/^https?:/i.test(path) || ytMusic)
    ? artworkUri(path, "original")
    : undefined;

/**
 * A playlist's artwork: four album covers in a 2×2 square, butted together
 * with no gutter or frame, or a single cover when there are fewer than four.
 */
export function Mosaic({ paths, size, radius }: Props) {
  const ytMusic = useYtMusicEnabled();
  if (paths.length < 4)
    return <Artwork uri={uri(paths[0], ytMusic)} size={size} radius={radius} sharp />;
  const half = size / 2;
  return (
    <View
      accessibilityIgnoresInvertColors
      className="flex-row flex-wrap overflow-hidden"
      style={{ width: size, height: size, borderRadius: radius }}
    >
      {paths.slice(0, 4).map((path) => (
        <Artwork key={path} uri={uri(path, ytMusic)} size={half} sharp />
      ))}
    </View>
  );
}
