import { streamedCoverUrls } from "@wave/core";

/** A streamed cover at the largest size YouTube has (Core's `streamedCoverUrls`), else [url] itself. */
export const largestCover = async (url: string): Promise<string | null> => {
  for (const asked of [...streamedCoverUrls(url), url]) {
    const image = await window.wave.yt.artwork(asked).catch(() => null);
    if (image !== null) return image;
  }
  return null;
};
