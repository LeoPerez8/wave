import { artworkUri, type ArtworkSource } from "@wave/client/artworkUri";

/** The hero photo's height as a share of the screen's width: the tabs stay on the first screen. */
const HERO_SHARE = 0.92;
/** The scrim's share of the hero, from its foot: the name sits on it. */
export const SCRIM_SHARE = 0.72;

/** The artist's name over the hero: Large Title's size. */
export const HERO_NAME_SIZE = 26;

/** How the artist page's hero, on a screen [width] wide, cuts its square photo. */
export const heroPhoto = (width: number): { readonly height: number; readonly top: number } => {
  const height = Math.round(width * HERO_SHARE);
  return { height, top: -(width - height) / 2 };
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

/**
 * The photo and name are in place by this share of their flight. In the rest they give way to the
 * page's own, with the buttons they covered.
 */
export const HERO_LANDS = 0.62;

/**
 * The `nativeID` of what lies over the photo. The photo flying home covers it, and Android hides it
 * there and then (PageClose.kt, in the react-native-screens patch): it would show again beside the
 * shrinking photo while the page fades.
 */
export const OVER_PHOTO = "flight-over";
