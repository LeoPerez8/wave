/** Keep poster IDs stable even when an artist or album is no longer available. */
export function posterPages(kinds: readonly string[]) {
  const pages = [0];
  if (kinds.includes("topArtists")) pages.push(1);
  if (kinds.includes("topAlbum")) pages.push(2);
  return pages;
}

/** Return to the shared poster, or to the summary if it has disappeared. */
export const sharedPageIndex = (pages: readonly number[], poster: number): number =>
  Math.max(0, pages.indexOf(poster));

/** Snap the three 9:16 Recap posters at the viewport centre, leaving a glimpse of neighbours. */
export function posterRail(viewport: number, height: number, count = 3) {
  const width = Math.floor(Math.min(viewport * 0.91, (height * 9) / 16));
  const gap = Math.round(width * 0.025);
  const interval = width + gap;
  return {
    width,
    gap,
    interval,
    inset: (viewport - width) / 2,
    indexAt: (offset: number) => Math.min(count - 1, Math.max(0, Math.round(offset / interval))),
  };
}
