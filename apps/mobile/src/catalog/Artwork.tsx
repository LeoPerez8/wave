import IconMusic from "@tabler/icons-react-native/IconMusic";
import { RADIUS, sizedCoverUrls } from "@wave/core";
import { Image, type ImageTransition } from "expo-image";
import { useLayoutEffect, useRef, useState } from "react";
import { Image as SoftwareImage, PixelRatio, StyleSheet, View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { rowIcon } from "@/components/rowIcon";
import { useArrival } from "@/motion/useArrival";
import { useCapturedImage, useInCapture } from "@/share/imageCapture";
import { useThemeColor } from "@/theme/useThemeColor";

import { CoverArrival, loadFade } from "./CoverArrival";
import { drawnLately, rememberDrawn } from "./drawnLately";
import { useShownCover, type CoverIdentity } from "./songArtwork";
import { TimedCover } from "./TimedCover";

const RowMusic = rowIcon(IconMusic);

type Props = {
  fit?: "cover" | "contain";
  identity?: CoverIdentity | undefined;
  onReady?: ((uri: string | undefined) => void) | undefined;
  retry?: number | undefined;
  /** Cached path or artwork URI; absent for files without embedded art. */
  uri?: string | undefined;
  size: number;
  /** Corner radius, for art set inside a rounded container; square by default. */
  radius?: number | undefined;
  /** Ask for a stored online cover at the size it shows (Core's `sizedCoverUrls`). */
  sharp?: boolean | undefined;
  /** Told the online address of the cover once it shows from there, as sharp as it gets. */
  onDrawn?: ((address: string) => void) | undefined;
  /** Leave it drawn from that address: its file kept on the device would load the same picture. */
  hold?: boolean | undefined;
  /** A song row's: the app log says how long it took to show. */
  timed?: boolean | undefined;
  /** Only passed by for now (`usePassedBy`): its placeholder, unless its picture is still in memory. */
  waiting?: boolean | undefined;
  /** Loading out of sight, to be shown whole once it has: with no fade as it loads. */
  unseen?: boolean | undefined;
};

/** The note glyph's stroke on an empty cover: decorative art, finer than any icon role. */
const PLACEHOLDER_STROKE = 1.25;

/**
 * A better address of a cover, over the stored one: each of [addresses] in
 * turn until one loads, so a missing one uncovers nothing but the stored cover.
 * What it drew stays while [addresses] change; another cover needs another `key`.
 */
function SharpCover({
  addresses,
  fit,
  radius,
  onLoad,
  onError,
}: {
  addresses: readonly string[];
  fit: "cover" | "contain";
  radius: number;
  onLoad: (address: string) => void;
  onError: (address: string) => void;
}) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const uri = addresses.find((address) => !failed.includes(address));
  if (uri === undefined) return null;
  return (
    <Image
      source={{ uri }}
      // As the stored cover's below: a medium URI's fallback never stays on disk.
      cachePolicy={uri.startsWith("content://") ? "memory" : "memory-disk"}
      // Always over an online cover.
      transition={loadFade(uri, addresses.at(-1))}
      onLoad={() => onLoad(uri)}
      onError={() => {
        setFailed((before) => [...before, uri]);
        onError(uri);
      }}
      style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      contentFit={fit}
      accessibilityIgnoresInvertColors
    />
  );
}

/** Album art, treated as a photograph: square, no frame, no rounding unless asked. */
export function Artwork({
  uri: input,
  identity,
  onReady,
  retry,
  size,
  fit = "cover",
  radius = RADIUS.none,
  sharp = false,
  onDrawn,
  hold = false,
  timed = false,
  waiting = false,
  unseen = false,
}: Props) {
  const [tertiary, fill] = useThemeColor(["tertiary", "fill"]);
  const inCapture = useInCapture();
  const pixels = PixelRatio.getPixelSizeForLayoutSize(size);
  const given = artworkUri(input, inCapture || fit === "contain" ? "original" : pixels);
  const waits = waiting && !drawnLately(given);
  const found = useShownCover(
    waits ? undefined : given,
    waits ? undefined : identity,
    pixels,
    retry,
  );
  const { uri, stored, failed } = hold
    ? { uri: found.address, stored: found.address, failed: undefined }
    : found;
  const ready = useRef(onReady);
  useLayoutEffect(() => {
    ready.current = onReady;
  }, [onReady]);
  useLayoutEffect(() => {
    ready.current?.(undefined);
    // Reset readiness before loading a new image or retrying it.
  }, [uri, retry]);
  // A mosaic's covers all say the same of themselves, so none is known to be the one shown before.
  const arrives = useArrival(
    // A cover that says nothing of itself is known by its address, which only waiting keeps back.
    identity === undefined ? given : identity.isMosaic ? undefined : JSON.stringify(identity),
    uri !== undefined,
  );
  const captured = useCapturedImage(uri);
  if (uri !== undefined && captured !== undefined) {
    // Drawn into a shared image: a bitmap the snapshot's software canvas can draw.
    return (
      <SoftwareImage
        key={JSON.stringify([uri, retry])}
        onLoad={() => onReady?.(uri)}
        source={{ uri }}
        style={{ width: size, height: size, borderRadius: radius, backgroundColor: fill }}
        resizeMode={fit}
        onLoadEnd={captured}
        accessibilityIgnoresInvertColors
      />
    );
  }
  const placeholder = (
    <View
      className="items-center justify-center bg-fill"
      style={{ width: size, height: size, borderRadius: radius }}
    >
      <RowMusic size={size / 4} color={tertiary} strokeWidth={PLACEHOLDER_STROKE} />
    </View>
  );
  if (uri !== undefined) {
    // Which cover this is, whatever address or size of it shows (#2611): expo-image blanks the
    // view when it changes, so it changes for another row's cover and not for this one's file.
    const coverKey = JSON.stringify([artworkUri(input, "original") ?? given, identity]);
    const sharper =
      sharp && !inCapture && stored !== undefined
        ? sizedCoverUrls(stored, pixels).slice(0, -1)
        : [];
    // Under a sharper cover the stored one stays put, and the kept file loads over both.
    const under = sharper.length > 0 && stored !== undefined ? stored : uri;
    const loaded = (address: string) => {
      rememberDrawn(address);
      if (address === uri) onReady?.(uri);
      if (uri === stored && address === (sharper[0] ?? uri)) onDrawn?.(uri);
    };
    const pictured = (
      ground: string | undefined,
      fade: ImageTransition | undefined,
      shown?: () => void,
    ) => {
      const drawn = {
        onLoad: () => {
          shown?.();
          loaded(under);
        },
        onError: under === uri ? failed : undefined,
        transition: unseen ? undefined : fade,
        // List rows are recycled; the key stops the previous track's artwork flashing.
        recyclingKey: coverKey,
        style: { width: size, height: size, borderRadius: radius, backgroundColor: ground },
        contentFit: fit,
        accessibilityIgnoresInvertColors: true,
      } as const;
      const cover = timed ? (
        <TimedCover {...drawn} address={under} />
      ) : (
        <Image
          {...drawn}
          source={{ uri: under }}
          // A medium URI may serve its original before migration. Never keep that fallback on disk.
          // Kept decoded in memory too: a recycled cell or a tab shown again draws it without
          // decoding it again (#1556). expo-image's default skips Glide's memory cache.
          cachePolicy={under.startsWith("content://") ? "memory" : "memory-disk"}
        />
      );
      // A sharp cover keeps this structure with nothing over it too: its album's cover may replace a
      // video's, and a new parent would remount what is drawn. The parent only lays out, so Android
      // makes no view for it.
      if (!sharp) return cover;
      return (
        <View style={{ width: size, height: size }}>
          {cover}
          {/* Mounted anew per cover: recycled rows don't inherit another's picture or failures. */}
          <SharpCover
            key={coverKey}
            fit={fit}
            addresses={under === uri ? sharper : [uri, ...sharper]}
            radius={radius}
            onLoad={loaded}
            onError={(address) => {
              if (address === uri) failed?.();
            }}
          />
        </View>
      );
    };
    if (!arrives || inCapture) return pictured(fill, loadFade(under, found.address));
    return (
      <CoverArrival placeholder={placeholder} size={size}>
        {(fade, shown) => pictured(undefined, fade, shown)}
      </CoverArrival>
    );
  }
  return placeholder;
}
