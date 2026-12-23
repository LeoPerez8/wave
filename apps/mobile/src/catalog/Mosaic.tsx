import { Image } from "expo-image";
import { useState } from "react";
import { PixelRatio, Platform, StyleSheet, View } from "react-native";

import { artworkUri, mosaicUri } from "@wave/client/artworkUri";
import { useInCapture } from "@/share/imageCapture";
import { useThemeColor } from "@/theme/useThemeColor";

import { Artwork } from "./Artwork";
import { useShownCover } from "./songArtwork";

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

const TILE = { title: "", artist: "", isMosaic: true };

/**
 * A playlist's artwork: four album covers in a 2×2 square, butted together
 * with no gutter or frame, or a single cover when there are fewer than four.
 * On Android the four are one image (#2699), except inside a shared image, which
 * draws with software bitmaps.
 */
export function Mosaic(props: Props) {
  const inCapture = useInCapture();
  const { paths, size, radius } = props;
  if (paths.length < 4)
    return <Artwork identity={TILE} uri={uri(paths[0])} size={size} radius={radius} sharp />;
  return Platform.OS === "android" && !inCapture ? <OneImage {...props} /> : <Tiles {...props} />;
}

/** The four covers, each its own image. */
function Tiles({ paths, size, radius }: Props) {
  const half = size / 2;
  return (
    <View
      accessibilityIgnoresInvertColors
      className="flex-row flex-wrap overflow-hidden"
      style={{ width: size, height: size, borderRadius: radius }}
    >
      {paths.slice(0, 4).map((path) => (
        <Artwork identity={TILE} key={path} uri={uri(path)} size={half} sharp />
      ))}
    </View>
  );
}

/** The covers a mosaic shows, and which playlist's they are, as far as the covers tell. */
interface Shown {
  readonly paths: readonly string[];
  readonly playlist: number;
}

/**
 * [shown] once [paths] are the covers: an edit changes one cover at most, so with three kept it is
 * the same playlist, whose image stays until the next is drawn. Else it is a recycled row's next
 * playlist, which starts blank.
 */
const nextShown = (shown: Shown, paths: readonly string[]): Shown => {
  if (paths.every((path, index) => path === shown.paths[index])) return shown;
  const kept = paths.filter((path) => shown.paths.includes(path)).length;
  return { paths, playlist: kept >= 3 ? shown.playlist : shown.playlist + 1 };
};

/**
 * The four covers as one image, which Android's artwork provider draws off the UI and JS threads
 * and keeps until they change (`mosaicUri`). When it can't (a cover missing, or online and not on
 * the device yet), the four covers show, and stay under the image until it has loaded.
 */
function OneImage({ paths: given, size, radius }: Props) {
  const fill = useThemeColor("fill");
  const paths = given.slice(0, 4);
  const pixels = PixelRatio.getPixelSizeForLayoutSize(size / 2);
  // Each cover as its own image would find it: its album's, the file kept on the device, or none.
  const covers = [
    useShownCover(uri(paths[0]), TILE, pixels).uri,
    useShownCover(uri(paths[1]), TILE, pixels).uri,
    useShownCover(uri(paths[2]), TILE, pixels).uri,
    useShownCover(uri(paths[3]), TILE, pixels).uri,
  ];
  const image = mosaicUri(covers, PixelRatio.getPixelSizeForLayoutSize(size));
  const [shown, setShown] = useState<Shown>({ paths, playlist: 0 });
  const next = nextShown(shown, paths);
  if (next !== shown) setShown(next);
  const [tiled, setTiled] = useState(false);
  if (image === undefined && !tiled) setTiled(true);
  return (
    <View style={{ width: size, height: size }}>
      {tiled && <Tiles paths={paths} size={size} radius={radius} />}
      {image !== undefined && (
        <Image
          source={{ uri: image }}
          // The provider keeps it on disk.
          cachePolicy="memory"
          recyclingKey={String(next.playlist)}
          onLoad={() => setTiled(false)}
          onError={() => setTiled(true)}
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: radius, backgroundColor: tiled ? undefined : fill },
          ]}
          contentFit="cover"
          accessibilityIgnoresInvertColors
        />
      )}
    </View>
  );
}
