/** Keep poster IDs stable even when an artist or album is no longer available. */
export function posterPages(kinds: readonly string[], hasAge = false) {
  const pages = [0];
  if (kinds.includes("topArtists")) pages.push(1);
  if (kinds.includes("topSongs")) pages.push(2);
  if (kinds.includes("habits")) pages.push(3);
  if (hasAge) pages.push(4);
  if (kinds.includes("topAlbum")) pages.push(5);
  return pages;
}

/** Return to the shared poster, or to the summary if it has disappeared. */
export const sharedPageIndex = (pages: readonly number[], poster: number): number =>
  Math.max(0, pages.indexOf(poster));

/** One stride per viewport. The inset keeps the liquid shader's poster budget even in full screen. */
export function posterRail(viewport: number, height: number, count: number) {
  const width = Math.max(0, Math.floor(Math.min(viewport - 2, (height * 9) / 16)));
  return {
    width,
    interval: viewport,
    inset: (viewport - width) / 2,
    indexAt: (offset: number) => {
      "worklet";
      return Math.min(count - 1, Math.max(0, Math.round(offset / viewport)));
    },
  };
}
