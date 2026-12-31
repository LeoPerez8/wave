import { displayTag, MOTION_MS } from "@wave/core";
import { useRef, type ComponentRef, type RefObject } from "react";
import { Dimensions, PixelRatio, StyleSheet, View } from "react-native";
import { useAnimatedStyle } from "react-native-reanimated";

import { artistPhotoNow } from "@/library/artistPhotos";
import { LARGE_TITLE_TRACKING } from "@/components/textVariants";
import { useLocalisation } from "@/localisation/localisation";
import { useFlightProgress } from "@/motion/FlightLayer";
import { useFlightSource, usePartAway } from "@/motion/flightSource";
import { startPageFlight } from "@/motion/pageFlight";
import { useThemeColor } from "@/theme/useThemeColor";

import type { ArtistImageSource } from "./ArtistImage";
import { artistPageSubject, flyingPortrait, HERO_LANDS, SCRIM_SHARE } from "./artistHero";

/** The foot of the photo it lies over, dark enough for the name on it and ending in the page. */
export function HeroScrim() {
  const background = useThemeColor("background");
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        {
          top: `${(1 - SCRIM_SHARE) * 100}%`,
          backgroundImage: [
            {
              type: "linear-gradient",
              direction: "to bottom",
              colorStops: [
                { color: `${background}00`, positions: ["0%"] },
                { color: `${background}B3`, positions: ["55%"] },
                { color: background, positions: ["100%"] },
              ],
            },
          ],
        },
      ]}
    />
  );
}

/**
 * For what the photo covers as it lands (Back, Follow, Play): there under it by then, so it comes in
 * as the photo gives way, never before the photo crosses it.
 */
export function useHeroArrival(flight: string) {
  const progress = useFlightProgress(flight, 1, true);
  return useAnimatedStyle(() => ({ opacity: progress.get() < HERO_LANDS ? 0 : 1 }));
}

export interface ArtistSource {
  readonly portrait: RefObject<ComponentRef<typeof View> | null>;
  readonly label: RefObject<ComponentRef<typeof View> | null>;
  readonly portraitAway: boolean;
  readonly labelAway: boolean;
  /** Call it as the tap happens, before the page is pushed. */
  readonly fly: () => void;
}

/**
 * A card or row whose portrait and name grow into the page of Library artist [opens] (`ArtistHero`).
 * [radius] is the portrait's, [size] the name's. It listens to nothing until it's tapped.
 */
export function useArtistSource(
  artist: ArtistImageSource,
  opens: number | undefined,
  { radius, size }: { readonly radius: number; readonly size: number },
): ArtistSource {
  const { language } = useLocalisation();
  const portrait = useRef<ComponentRef<typeof View>>(null);
  const label = useRef<ComponentRef<typeof View>>(null);
  const { key, from, left } = useFlightSource(opens);
  const portraitAway = usePartAway(key, "portrait");
  const labelAway = usePartAway(key, "name");
  const fly = () => {
    if (opens === undefined) return;
    const { width } = Dimensions.get("window");
    const photos = flyingPortrait(
      { ...artist, photo: artistPhotoNow(artist.name) },
      PixelRatio.getPixelSizeForLayoutSize(width),
    );
    if (photos === undefined) return;
    left(
      startPageFlight(
        artistPageSubject(opens),
        {
          ms: MOTION_MS.portraitToPage,
          underChrome: true,
          keeps: true,
          parts: {
            portrait: {
              draw: { ...photos, cover: () => <HeroScrim /> },
              from: { at: from(portrait), radius },
              window: [0, HERO_LANDS],
              dissolves: true,
            },
            name: {
              draw: {
                text: displayTag(artist.name, "artist", language),
                weight: 300,
                tracking: LARGE_TITLE_TRACKING,
              },
              from: { at: from(label), size, weight: 500 },
              outward: true,
              // It stays whole until the end: the page's own is under the photo until then.
              window: [0, HERO_LANDS],
            },
          },
        },
        "portrait",
      ),
    );
  };
  return { portrait, label, portraitAway, labelAway, fly };
}
