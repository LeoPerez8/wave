import { displayTag, MOTION_MS } from "@wave/core";
import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type RefObject,
} from "react";
import { Dimensions, PixelRatio, StyleSheet, View } from "react-native";

import { artistPhotoNow } from "@/library/artistPhotos";
import { useLocalisation } from "@/localisation/localisation";
import { endLook, flights } from "@/motion/flight";
import { startPageFlight } from "@/motion/pageFlight";
import { usePartRows } from "@/motion/PartingRows";
import { useThemeColor } from "@/theme/useThemeColor";

import type { ArtistImageSource } from "./ArtistImage";
import { artistPageSubject, flyingPortrait, heroPlaces } from "./artistHero";

const unheard = (): (() => void) => () => {};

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
  const partRows = usePartRows();
  const portrait = useRef<ComponentRef<typeof View>>(null);
  const label = useRef<ComponentRef<typeof View>>(null);
  // Which artist flew from here, so a recycled row neither hides nor calls home another's portrait.
  const [flown, setFlown] = useState<{ readonly opens: number; readonly key: string }>();
  const key = flown !== undefined && flown.opens === opens ? flown.key : undefined;
  const isAway = (part: string) => () =>
    key !== undefined && endLook(flights.get().get(key), part, "from") === "away";
  const subscribe = key === undefined ? unheard : flights.subscribe;
  const portraitAway = useSyncExternalStore(subscribe, isAway("portrait"));
  const labelAway = useSyncExternalStore(subscribe, isAway("name"));
  const showing = useRef(opens);
  useLayoutEffect(() => {
    showing.current = opens;
  }, [opens]);
  const fly = () => {
    if (opens === undefined) return;
    const { width } = Dimensions.get("window");
    const photos = flyingPortrait(
      { ...artist, photo: artistPhotoNow(artist.name) },
      PixelRatio.getPixelSizeForLayoutSize(width),
    );
    if (photos === undefined) return;
    const from = (view: ArtistSource["portrait"]) => () =>
      showing.current === opens ? view.current : null;
    const flight = startPageFlight(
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
    );
    if (flight === undefined) return;
    setFlown({ opens, key: flight });
    partRows(flight);
  };
  return { portrait, label, portraitAway, labelAway, fly };
}
