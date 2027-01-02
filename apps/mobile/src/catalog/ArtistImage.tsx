import { rowIcon } from "@/components/rowIcon";
import { Crossfade } from "@/motion/Crossfade";
import { useLayoutEffect, type ReactNode } from "react";
import { artistInitial, displayTag, fullRadius } from "@wave/core";
import IconUser from "@tabler/icons-react-native/IconUser";
import { Image, type ImageTransition } from "expo-image";
import { Image as SoftwareImage, PixelRatio, View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { Text } from "@/components/Text";
import { useArtistPhoto } from "@/library/artistPhotos";
import { useLocalisation } from "@/localisation/localisation";
import { useArrival } from "@/motion/useArrival";
import { useCapturedImage, useInCapture } from "@/share/imageCapture";
import { useThemeColor } from "@/theme/useThemeColor";

import { CoverArrival, loadFade } from "./CoverArrival";
import { drawnLately, rememberDrawn } from "./drawnLately";
import { MONOGRAM_SHARE, monogramVariant } from "./monogramType";

const RowUser = rowIcon(IconUser);

/** What an artist image needs: the artist's name and image (see `ArtistRow`). */
export interface ArtistImageSource {
  readonly name: string;
  readonly thumbPath: string | null;
  readonly artworkPath: string | null;
  /** An image online (a YouTube Music artist's), shown when there's no file. */
  readonly imageUrl?: string | null | undefined;
  /** A disabled online entry must show its placeholder even when a photo is cached. */
  readonly placeholder?: boolean | undefined;
}

type Props = {
  fit?: "cover" | "contain";
  artist: ArtistImageSource;
  size: number;
  /** Full-size image (the artist page); rows and menus use the thumbnail. */
  large?: boolean;
  /**
   * Part of a share image (a Recap slide), which keeps its own scale: an initial is drawn in
   * proportion to the circle instead of in a type role.
   */
  shareScale?: boolean;
  /** Square, edge to edge: the artist page's hero photo. */
  square?: boolean;
  loadingPicture?: ReactNode;
  /** The lead portrait of a shared print waits for both lookup and decoding. */
  awaitingPhoto?: boolean;
  onReady?: ((uri: string | undefined) => void) | undefined;
  /** Only passed by for now (`usePassedBy`): the initial, unless its photo is still in memory. */
  waiting?: boolean | undefined;
};

/**
 * An artist, as a circle (the one round image in the catalog, so artists read
 * apart from albums): their downloaded photo, else their album-artwork image,
 * else their initial on a tinted field.
 */
export function ArtistImage({
  artist,
  size,
  fit = "cover",
  large = false,
  shareScale = false,
  square = false,
  loadingPicture,
  awaitingPhoto,
  onReady,
  waiting = false,
}: Props) {
  const fill = useThemeColor("fill");
  const photo = useArtistPhoto(artist.name);
  const inCapture = useInCapture();
  const found = artist.placeholder
    ? undefined
    : artworkUri(
        { ...artist, photo },
        inCapture || fit === "contain"
          ? "original"
          : large
            ? PixelRatio.getPixelSizeForLayoutSize(size)
            : "thumbnail",
      );
  const uri = waiting && !drawnLately(found) ? undefined : found;
  const circle = { width: size, height: size, borderRadius: square ? 0 : fullRadius(size) };
  const arrives = useArrival(artist.name, uri !== undefined);
  const captured = useCapturedImage(uri);
  const initial = !awaitingPhoto && uri === undefined ? artist.name : undefined;
  useLayoutEffect(() => {
    // Invalidate the last bitmap when the source changes. A known miss
    // prints the initial immediately, while a decode error keeps Retry available.
    onReady?.(initial);
  }, [onReady, initial, uri]);
  if (uri !== undefined && captured !== undefined) {
    // Drawn into a shared image: a bitmap the snapshot's software canvas can draw.
    return (
      <SoftwareImage
        key={uri}
        source={{ uri }}
        style={[circle, { backgroundColor: fill }]}
        resizeMode={fit}
        onLoad={() => onReady?.(uri)}
        onLoadEnd={captured}
        accessibilityIgnoresInvertColors
      />
    );
  }
  const monogram = (
    <ArtistMonogram name={artist.name} size={size} shareScale={shareScale} square={square} />
  );
  const photoOf = (
    address: string,
    { ground, fade, loaded }: { ground?: string; fade?: ImageTransition; loaded?: () => void },
  ) => (
    <Image
      source={{ uri: address }}
      // Medium URIs fall back to originals while the one-time migration is pending.
      // Kept decoded in memory too: a recycled cell or a tab shown again draws it without
      // decoding it again (#1556). expo-image's default skips Glide's memory cache.
      cachePolicy={address.startsWith("content://") ? "memory" : "memory-disk"}
      transition={fade}
      onLoad={() => {
        rememberDrawn(address);
        loaded?.();
      }}
      // List rows are recycled; the key stops the previous artist's image flashing.
      recyclingKey={address}
      style={[circle, { backgroundColor: ground }]}
      contentFit={fit}
      accessibilityIgnoresInvertColors
    />
  );
  const crossfades = large && square && !inCapture;
  const picture =
    uri === undefined ? (
      (loadingPicture ?? monogram)
    ) : arrives && !crossfades && !inCapture ? (
      <CoverArrival placeholder={monogram} size={size}>
        {(fade, loaded) => photoOf(uri, { fade, loaded })}
      </CoverArrival>
    ) : (
      photoOf(uri, { ground: fill, fade: loadFade(uri) })
    );
  if (!crossfades) return picture;
  return (
    <Crossfade opaque swapKey={uri ?? (loadingPicture ? "loading" : "initial")}>
      {picture}
    </Crossfade>
  );
}

/** The person glyph's stroke on an empty circle: decorative art, finer than any icon role. */
const MONOGRAM_STROKE = 1.25;

/**
 * The share of the hero's square, from its top, the initial is centred in: above the name over
 * the hero's foot (`ArtistHero`).
 */
const HERO_LETTER_AREA = 0.7;

/**
 * A share image's or the hero's initial: its line as a share of the square, as its size is
 * `MONOGRAM_SHARE`.
 */
const MONOGRAM_LINE = 0.52;

/**
 * An artist circle with no picture: their initial in the type role the circle's size takes
 * (`monogramVariant`: Body on a row, Title 1 on a tile), or in proportion to the circle in a
 * share image; square, as the artist page's hero, the field fills the hero and the initial is a
 * display in proportion to it. A person glyph when the name has no letter. It doesn't follow
 * the system font size.
 */
function ArtistMonogram({
  name,
  size,
  shareScale = false,
  square = false,
}: {
  name: string;
  size: number;
  shareScale?: boolean;
  square?: boolean;
}) {
  const secondary = useThemeColor("secondary");
  const { language } = useLocalisation();
  // Of the name as it is shown: an untagged artist's is translated.
  const initial = artistInitial(displayTag(name, "artist", language));
  const variant = monogramVariant(size);
  return (
    <View
      className="items-center justify-center overflow-hidden bg-fill"
      style={{ width: size, height: size, borderRadius: square ? 0 : fullRadius(size) }}
    >
      {initial === "" ? (
        <RowUser size={size / 3} color={secondary} strokeWidth={MONOGRAM_STROKE} />
      ) : square ? (
        // The hero's name covers its lower part: the initial is centred over the rest.
        <View
          className="items-center justify-center"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: size * HERO_LETTER_AREA,
          }}
        >
          <Text
            // A display, in the index role's light voice, in proportion to the hero.
            variant="index"
            weight={300}
            tone="secondary"
            allowFontScaling={false}
            style={{ fontSize: size * MONOGRAM_SHARE, lineHeight: size * MONOGRAM_LINE }}
          >
            {initial}
          </Text>
        </View>
      ) : shareScale ? (
        <Text
          variant="title1"
          tone="secondary"
          allowFontScaling={false}
          // A share image sizes type from its own unit (DESIGN.md › Typography).
          style={{ fontSize: size * MONOGRAM_SHARE, lineHeight: size * MONOGRAM_LINE }}
        >
          {initial}
        </Text>
      ) : (
        <Text
          variant={variant}
          weight={variant === "title1" ? 300 : 400}
          tone="secondary"
          allowFontScaling={false}
        >
          {initial}
        </Text>
      )}
    </View>
  );
}
