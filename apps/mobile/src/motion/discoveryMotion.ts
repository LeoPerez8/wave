import type { ArtworkPalette } from "@wave/core";

/** A cover reveals only after its decoded image is ready and motion is allowed. */
export function recognizedCoverCanReveal(input: {
  matched: boolean;
  uri: string | undefined;
  readyUri: string | undefined;
  reducedMotion: boolean;
}): boolean {
  return (
    input.matched && input.uri !== undefined && input.uri === input.readyUri && !input.reducedMotion
  );
}

/** A selected artist's representative artwork colour, or the theme accent for no palette. */
export function djPaletteColor(
  palette: ArtworkPalette | null | undefined,
  fallback: string,
): string {
  return palette?.dominant ?? palette?.vibrant ?? palette?.muted ?? fallback;
}

/** The visual endpoints for DJ's selected and unselected tile artwork. */
export function djSelectionVisual(progress: number, size: number, inset: number) {
  "worklet";
  const value = Math.max(0, Math.min(1, progress));
  return {
    pictureScale: 1 + (size / (size - inset * 2) - 1) * (1 - value),
    ringOpacity: value,
    checkOpacity: value,
    checkScale: 0.7 + 0.3 * value,
  } as const;
}
