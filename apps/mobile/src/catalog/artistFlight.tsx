import { displayTag, MOTION_MS } from "@wave/core";
import { useRef, type ComponentRef, type RefObject } from "react";
import { Dimensions, PixelRatio, StyleSheet, View } from "react-native";

import { artistPhotoNow } from "@/library/artistPhotos";
import { useLocalisation } from "@/localisation/localisation";
import { useFlightSource, usePartAway } from "@/motion/flightSource";
import { startPageFlight } from "@/motion/pageFlight";
import { useThemeColor } from "@/theme/useThemeColor";

import type { ArtistImageSource } from "./ArtistImage";
import { artistPageSubject, flyingPortrait, heroPlaces } from "./artistHero";

/** The hero's foot, dark enough for the name over it. */
export function HeroScrim() {
  const background = useThemeColor("background");
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        {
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
          parts: {
            portrait: { draw: photos, from: { at: from(portrait), radius }, window: [0, 0.8] },
            // The hero's own is under the photo until it lands.
            scrim: {
              draw: { node: () => <HeroScrim /> },
              from: { at: heroPlaces(width).scrim, opacity: 0 },
              window: [0.4, 0.8],
            },
            name: {
              draw: { text: displayTag(artist.name, "artist", language), weight: 400 },
              from: { at: from(label), size },
              window: [0, 0.8],
            },
          },
        },
        "portrait",
      ),
    );
  };
  return { portrait, label, portraitAway, labelAway, fly };
}
