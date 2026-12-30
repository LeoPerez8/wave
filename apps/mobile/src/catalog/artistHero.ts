import type { OverlayRect } from "@wave/core";
import { artworkUri, type ArtworkSource } from "@wave/client/artworkUri";

/** The hero photo's height as a share of the screen's width: the tabs stay on the first screen. */
const HERO_SHARE = 0.92;
/** The scrim's share of the hero, from its foot: the name sits on it. */
const SCRIM_SHARE = 0.72;

/** The artist's name over the hero: Large Title's size. */
export const HERO_NAME_SIZE = 26;

/** Where the artist page's hero draws its photo and scrim on a screen [width] wide, unscrolled. */
export const heroPlaces = (
  width: number,
): { readonly height: number; readonly photoTop: number; readonly scrim: OverlayRect } => {
  const height = Math.round(width * HERO_SHARE);
  return {
    height,
    photoTop: -(width - height) / 2,
    scrim: { left: 0, top: height * (1 - SCRIM_SHARE), right: width, bottom: height },
  };
};

/** What the flight to Library artist [id]'s page is called (`startPageFlight`, `withFlight`). */
export const artistPageSubject = (id: number): string => `artist:${id}`;

/**
 * The photo that flies to an artist's page, [pixels] wide there, and the row's own thumbnail to
 * show until it's decoded. Undefined without one kept on the phone: the page opens as it does.
 */
export const flyingPortrait = (
  source: ArtworkSource & { readonly placeholder?: boolean | undefined },
  pixels: number,
): { readonly image: string; readonly preview: string } | undefined => {
  if (source.placeholder === true) return undefined;
  const image = artworkUri(source, pixels);
  const preview = artworkUri(source, "thumbnail");
  if (image === undefined || preview === undefined || /^https?:/.test(image)) return undefined;
  return { image, preview };
};

/** How much of the page under the photo shows, with its flight at [progress]. */
export const pageShown = (progress: number): number => {
  "worklet";
  const left = 1 - Math.max(0, Math.min(1, (progress - 0.5) / 0.4));
  return 1 - left ** 3;
};
