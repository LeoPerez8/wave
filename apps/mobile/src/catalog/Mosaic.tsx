import { Image } from "expo-image";
import { MOTION_MS } from "@wave/core";
import { useEffect, useRef, useState } from "react";
import { PixelRatio, Platform, StyleSheet, View } from "react-native";

import { artworkUri, mosaicUri } from "@wave/client/artworkUri";
import { motionDuration } from "@/motion/motionDuration";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useInCapture } from "@/share/imageCapture";
import { useThemeColor } from "@/theme/useThemeColor";

import { Artwork } from "./Artwork";
import { composedMosaic, composeMosaic, keepMosaic } from "./composedMosaics";
import { useShownCover } from "./songArtwork";

type Props = {
  /**
   * Whose mosaic it is, a playlist's name. Its next covers fade in over the ones shown; without it,
   * or for another playlist in a recycled row, they take their place as they load.
   */
  owner?: string | undefined;
  /**
   * Covers from Core's `playlistMosaic`: none, one, or four. Each a cached
   * artwork file, or a YT Music entry's cover address.
   */
  paths: readonly string[];
  size: number;
  /** Corner radius of the whole mosaic, clipped to it; square by default. */
  radius?: number | undefined;
  /** All of it shows; not called while a cover is missing. */
  onReady?: (() => void) | undefined;
};

/** Keep the address as a local lookup key even when YT Music is off. */
const uri = (path: string | undefined) => artworkUri(path, "original");

const TILE = { title: "", artist: "", isMosaic: true };

/**
 * A playlist's artwork: four album covers in a 2×2 square, butted together
 * with no gutter or frame, or a single cover when there are fewer than four.
 * On Android the four are one image once the phone keeps them all (#2699), except inside a
 * shared image, which draws with software bitmaps.
 */
export function Mosaic(props: Props) {
  const inCapture = useInCapture();
  const { paths, size, radius, onReady } = props;
  if (paths.length < 4)
    return (
      <Artwork
        identity={TILE}
        uri={uri(paths[0])}
        size={size}
        radius={radius}
        sharp
        onReady={onReady && ((shown) => shown !== undefined && onReady())}
      />
    );
  return Platform.OS === "android" && !inCapture ? <OneImage {...props} /> : <Tiles {...props} />;
}

const ONLINE = /^https?:/i;

/** What a cover of a mosaic needs to stay drawn from its online address (`Artwork`'s `hold`). */
interface Holding {
  readonly held: (path: string) => boolean;
  readonly onDrawn: (address: string) => void;
}

/** The four covers, each its own image. */
function Tiles({ paths, size, radius, holding, onReady }: Props & { holding?: Holding }) {
  const half = size / 2;
  const ready = useRef(new Set<string>());
  const show = (path: string) => (shown: string | undefined) => {
    if (shown === undefined) return;
    ready.current.add(path);
    if (paths.slice(0, 4).every((each) => ready.current.has(each))) onReady?.();
  };
  return (
    <View
      accessibilityIgnoresInvertColors
      className="flex-row flex-wrap overflow-hidden"
      style={{ width: size, height: size, borderRadius: radius }}
    >
      {paths.slice(0, 4).map((path) => (
        <Artwork
          identity={TILE}
          key={path}
          uri={uri(path)}
          size={half}
          sharp
          hold={holding?.held(path)}
          onDrawn={holding?.onDrawn}
          onReady={onReady && show(path)}
        />
      ))}
    </View>
  );
}

/** The next mosaic's fade over the last, which Android runs and scales. */
const NEXT_FADE = { duration: MOTION_MS.tileCrossfade } as const;

/** A mosaic that has loaded: its image, and the covers in it as asked for and as addressed. */
interface Drawn {
  readonly image: string;
  readonly paths: readonly string[];
  readonly addresses: readonly (string | undefined)[];
  readonly owner: string | undefined;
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
  holding,
}: {
  path: string;
  at: number;
  before: Drawn;
  size: number;
  holding: Holding;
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
        hold={holding.held(path)}
        onDrawn={holding.onDrawn}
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
 * The four covers as one image, which Android's artwork provider draws off the UI and JS threads
 * and keeps until they change (`mosaicUri`). It shows from the first frame when the phone keeps
 * all four, which for online covers is known from the image drawn before (`composedMosaic`).
 * Until then the four covers show for the whole visit, and the image is drawn for the next one.
 * They show too when it can't be drawn. When covers change, those still in the mosaic stay drawn
 * and the others start blank, as four images would: a recycled row's next playlist may share some.
 */
function OneImage({ owner, paths: given, size, radius, onReady }: Props) {
  const fill = useThemeColor("fill");
  const enabled = useYtMusicEnabled();
  const paths = given.slice(0, 4);
  const width = PixelRatio.getPixelSizeForLayoutSize(size);
  const half = PixelRatio.getPixelSizeForLayoutSize(size / 2);
  // Each cover as its own image would find it: its album's, the file kept on the device, or none.
  const covers = [
    useShownCover(uri(paths[0]), TILE, half),
    useShownCover(uri(paths[1]), TILE, half),
    useShownCover(uri(paths[2]), TILE, half),
    useShownCover(uri(paths[3]), TILE, half),
  ];
  const addresses = covers.map(({ address }) => address);
  // Covers that are all files name their image themselves; only online ones need remembering.
  const key = addresses.some((address) => address !== undefined && ONLINE.test(address))
    ? JSON.stringify([width, ...addresses])
    : undefined;
  const kept = mosaicUri(
    covers.map((cover) => cover.uri),
    width,
  );
  const composed = composedMosaic(key);
  const image = kept ?? composed;
  const [failed, setFailed] = useState<string>();
  const [drawn, setDrawn] = useState<Drawn>();
  // The playlist's next mosaic, loaded and fading in over the one drawn.
  const [arriving, setArriving] = useState<Drawn>();
  useEffect(() => {
    if (arriving === undefined) return;
    const timer = setTimeout(() => {
      setDrawn(arriving);
      setArriving(undefined);
    }, motionDuration(MOTION_MS.tileCrossfade));
    return () => clearTimeout(timer);
  }, [arriving]);
  if (arriving !== undefined && (arriving.image !== image || arriving.owner !== owner)) {
    setDrawn(arriving);
    setArriving(undefined);
  }
  // An edit undone finds its image still loaded, which won't tell again (`onLoad`).
  const settled = image !== undefined && drawn?.image === image;
  // The mosaic shown before this one, while a cover of it is still in this one.
  let before = settled ? undefined : drawn;
  const same = owner !== undefined && before?.owner === owner;
  if (before !== undefined && !same && !paths.some((path) => drawn?.paths.includes(path))) {
    before = undefined;
    setDrawn(undefined);
  }
  // The covers showing as four images. They stay so while one of them is still in the mosaic.
  const [tiles, setTiles] = useState<readonly string[]>();
  // The online addresses the covers on show are drawn from.
  const [online, setOnline] = useState<readonly string[]>([]);
  const tiled =
    !settled &&
    before === undefined &&
    (image === undefined || image === failed || paths.some((path) => tiles?.includes(path)));
  if (tiled ? tiles?.join("\n") !== paths.join("\n") : tiles !== undefined) {
    setTiles(tiled ? paths : undefined);
    setOnline(online.filter((address) => addresses.includes(address)));
  }
  if (settled && online.length > 0) setOnline([]);
  const holding: Holding = {
    held: (path) => {
      const address = addresses[paths.indexOf(path)];
      return enabled && address !== undefined && online.includes(address);
    },
    onDrawn: (address) => {
      if (ONLINE.test(address))
        setOnline((before) => (before.includes(address) ? before : [...before, address]));
    },
  };
  // A cover held spared its file's load, so drawing the image adds none to what four images take.
  const next =
    tiled && kept !== failed && kept !== composed && paths.some(holding.held) ? kept : undefined;
  useEffect(() => {
    if (key !== undefined && next !== undefined) void composeMosaic(key, next);
  }, [key, next]);
  // The same playlist's mosaic is held whole until its next image fades in over it.
  const fades = same && image !== undefined && image !== failed;
  const stays = (path: string, at: number) =>
    path === before?.paths[at] && addresses[at] === before.addresses[at];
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
      {before !== undefined &&
        !fades &&
        paths.map(
          (path, at) =>
            !stays(path, at) && (
              <Quarter
                key={path}
                path={path}
                at={at}
                before={before}
                size={size}
                holding={holding}
              />
            ),
        )}
      {tiled && (
        <Tiles paths={paths} size={size} radius={radius} holding={holding} onReady={onReady} />
      )}
      {image !== undefined && !tiled && (
        <Image
          // A view of its own per mosaic: one that can't load covers nothing with the last.
          key={image}
          source={{ uri: image }}
          // The provider keeps it on disk.
          cachePolicy="memory"
          transition={fades ? NEXT_FADE : undefined}
          onLoad={() => {
            const next = { image, paths, addresses, owner };
            if (fades) setArriving(next);
            else setDrawn(next);
            if (key !== undefined) keepMosaic(key, image);
            onReady?.();
          }}
          onError={() => {
            setFailed(image);
            if (key !== undefined) keepMosaic(key, null);
          }}
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: radius, backgroundColor: before !== undefined ? undefined : fill },
          ]}
          contentFit="cover"
          accessibilityIgnoresInvertColors
        />
      )}
    </View>
  );
}
