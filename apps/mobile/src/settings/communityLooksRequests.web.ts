import {
  chooseCustomInk,
  DEFAULT_THEME_CHOICE,
  lookSnapshot,
  writeGlassSettings,
  writeLookSnapshot,
  type GalleryLook,
  type GlassSettings,
  type ThemeChoice,
} from "@wave/core";

/** A made-up community Look for the canvas: its mode, colours and glass. */
const sample = (
  id: string,
  name: string,
  author: string,
  appearance: "light" | "dark",
  inks: Partial<Record<"light" | "dark" | "primary" | "secondary", string>>,
  glass: GlassSettings,
): GalleryLook => {
  let theme: ThemeChoice = DEFAULT_THEME_CHOICE;
  for (const [group, hex] of Object.entries(inks) as [keyof typeof inks, string][])
    theme = chooseCustomInk(theme, group, hex);
  return {
    id,
    name,
    snapshot: writeLookSnapshot(
      lookSnapshot({
        appearance,
        theme: JSON.stringify(theme),
        pageGradient: "primary",
        nowPlayingColours: "on",
        glass: writeGlassSettings(glass),
        icon: null,
      }),
    ),
    author: { name: author, photoUrl: null },
  };
};

/** The canvas's gallery: a few made-up Looks, so Community Looks has cards to draw. */
const SAMPLES: readonly GalleryLook[] = [
  sample(
    "canvas-ocean",
    "Ocean",
    "Ana",
    "dark",
    { dark: "#08161f", primary: "#4fb3d9" },
    { blur: 36, refraction: 12, tint: 61, rim: 100 },
  ),
  sample(
    "canvas-peach",
    "Peach",
    "Rafa",
    "light",
    { light: "#fbf1ea", primary: "#c0583d" },
    { blur: 16, refraction: 12, tint: 86, rim: 0 },
  ),
  sample(
    "canvas-forest",
    "Forest",
    "Caio",
    "dark",
    { dark: "#0d1710", primary: "#6fbf73" },
    { blur: 48, refraction: 12, tint: 50, rim: 150 },
  ),
];

/** Web canvas: a fixed gallery, and nothing reaches the sync service (communityLooksRequests.ts). */
export const fetchGalleryPage = async (_cursor: string | null): Promise<string> =>
  JSON.stringify({ looks: SAMPLES, next: null });

/** Web canvas: an apply goes nowhere. */
export const sendSignedOutApply = async (_path: string, _body: string): Promise<void> => {};
