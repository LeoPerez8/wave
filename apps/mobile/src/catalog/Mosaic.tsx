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
 * On Android the four are one image once the phone keeps them all (#2699), except inside a shared image, which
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

/** A mosaic that has loaded: its image, and the covers in it as asked for and as found. */
interface Drawn {
  readonly image: string;
  readonly paths: readonly string[];
  readonly covers: readonly (string | undefined)[];
}

/** Where quarter [at] of a mosaic sits, in reading order. */
const place = (at: number, half: number) =>
  ({
    position: "absolute",
    left: (at % 2) * half,
    top: (at >> 1) * half,
    width: half,
    height: half,
  }) as const;

/**
 * Cover [path] at quarter [at], over the mosaic shown before. One that was in it
 * shows from there until its own image has loaded.
 */
function Quarter({
  path,
  at,
  before,
  size,
}: {
  path: string;
  at: number;
  before: Drawn;
  size: number;
}) {
  const half = size / 2;
  const was = before.paths.indexOf(path);
  const [loaded, setLoaded] = useState(false);
  return (
    <View style={[place(at, half), { overflow: "hidden" }]}>
      <Artwork
        identity={TILE}
        uri={uri(path)}
        size={half}
        sharp
        onReady={(shown) => shown !== undefined && setLoaded(true)}
      />
      {was >= 0 && !loaded && (
        <Image
          source={{ uri: before.image }}
          cachePolicy="memory"
          style={{
            position: "absolute",
            left: -(was % 2) * half,
            top: -(was >> 1) * half,
            width: size,
            height: size,
          }}
          contentFit="cover"
          accessibilityIgnoresInvertColors
        />
      )}
    </View>
  );
}

/**
 * The four covers as one image once the device keeps them all, which Android's artwork provider
 * draws off the UI and JS threads and keeps until they change (`mosaicUri`). Until then, or when
 * it can't be drawn, the four covers show, and stay under the image until it has loaded. When
 * covers change, those still in the mosaic stay drawn and the others start blank, as four images
 * would: a recycled row's next playlist may share some.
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
  const [tiled, setTiled] = useState(false);
  if (image === undefined && !tiled) setTiled(true);
  const [drawn, setDrawn] = useState<Drawn>();
  // The mosaic shown before this one, while a cover of it is still in this one.
  let before = drawn?.image === image ? undefined : drawn;
  if (before !== undefined && !paths.some((path) => drawn?.paths.includes(path))) {
    before = undefined;
    setDrawn(undefined);
  }
  /** Whether quarter [at] still shows the cover it had. The same cover's address may be online again. */
  const stays = (path: string, at: number) =>
    path === before?.paths[at] && (covers[at] === before.covers[at] || covers[at] === uri(path));
  return (
    <View
      style={[
        { width: size, height: size },
        before !== undefined && { borderRadius: radius, overflow: "hidden" },
      ]}
    >
      {before !== undefined && (
        <Image
          key={before.image}
          source={{ uri: before.image }}
          cachePolicy="memory"
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
          contentFit="cover"
          accessibilityIgnoresInvertColors
        />
      )}
      {before !== undefined
        ? paths.map(
            (path, at) =>
              !stays(path, at) && (
                <Quarter key={path} path={path} at={at} before={before} size={size} />
              ),
          )
        : tiled && <Tiles paths={paths} size={size} radius={radius} />}
      {image !== undefined && (
        <Image
          // A view of its own per mosaic: one that can't load covers nothing with the last.
          key={image}
          source={{ uri: image }}
          // The provider keeps it on disk.
          cachePolicy="memory"
          onLoad={() => {
            setDrawn({ image, paths, covers });
            setTiled(false);
          }}
          onError={() => setTiled(true)}
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: radius,
              backgroundColor: tiled || before !== undefined ? undefined : fill,
            },
          ]}
          contentFit="cover"
          accessibilityIgnoresInvertColors
        />
      )}
    </View>
  );
}
