import type { ArtworkPalette } from "@wave/core";
import { LISTENING_WAVE } from "@wave/core";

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

/** One bar's vertical image clip, growing from the listening waveform to the full cover. */
export function recognizedCoverClipRect(progress: number, size: number, index: number) {
  "worklet";
  const unit = size / 33;
  const x = index / 32;
  const phase = Math.max(0, Math.min(1, (progress - x * 0.12) / (1 - x * 0.12)));
  const wave = Math.abs(Math.sin((x * size * Math.PI * 2) / LISTENING_WAVE.wavelength));
  const startHeight = LISTENING_WAVE.stroke + LISTENING_WAVE.amplitude * (0.7 + 1.3 * wave);
  const height = startHeight + (size - startHeight) * phase;
  return {
    x: unit * index,
    y: (size - height) / 2,
    width: unit,
    height,
  } as const;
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
