/**
 * The page-top gradient (Settings › Appearance, docs/spec.md "Visual
 * design"): off by default; on, the top of every page takes a short, very
 * subtle fade from a cover's colours into the theme's ground
 * (`PAGE_TOP_FADE`, drawn by `groundGradient`).
 */

import type { ArtworkPalette } from "./palette.ts";

/**
 * Where the tint's colours come from: none ("off"), the page's cover or the
 * playing song's ("cover"), or the theme's primary colour on pages without a
 * cover of their own ("primary").
 */
export type PageGradientMode = "off" | "cover" | "primary";

/** The modes in the order Settings lists them. */
export const PAGE_GRADIENT_MODES: readonly PageGradientMode[] = ["off", "cover", "primary"];

/**
 * The mode from what the key-value store holds: nothing is off, and "on" (the
 * switch this setting was before it had modes) is Cover, as it still stores.
 */
export const readPageGradient = (stored: string | null): PageGradientMode =>
  stored === "on" ? "cover" : stored === "primary" ? "primary" : "off";

/**
 * What to store for [mode]: nothing when off, so it reads back (and syncs) as
 * the default, and "on" for Cover, so a Wave from before the modes reads it.
 */
export const storedPageGradient = (mode: PageGradientMode): string | null =>
  mode === "cover" ? "on" : mode === "primary" ? "primary" : null;

/**
 * A page's own cover, as far as its colours go: null for a page without one
 * (Home, Search, Settings…), "loading" while an album, playlist or artist
 * page reads its cover's colours, then those colours (null when none are
 * known, as for a playlist's own photo).
 */
export type PageCover = null | "loading" | { readonly palette: ArtworkPalette | null };

/**
 * The colours a page's top fades from: its own cover's, else the playing
 * song's (null, no colour, when nothing plays), or with [primary] (the theme's
 * primary colour, in the Primary colour mode) that colour alone. While its
 * cover's colours load it shows none, so the fallback never flashes before them.
 */
export const pageGradientPalette = (
  cover: PageCover,
  playing: ArtworkPalette | null,
  primary?: string,
): ArtworkPalette | null => {
  if (cover === "loading") return null;
  return cover?.palette ?? (primary === undefined ? playing : { vibrant: primary });
};
