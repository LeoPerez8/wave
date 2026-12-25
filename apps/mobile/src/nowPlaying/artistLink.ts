import { artistLink, COVERED_PATH, type ArtistLink } from "@wave/core";

/** Local metadata can arrive after the sheet; the track id already makes its line live. */
export const nowPlayingLibraryArtistLink = (options: {
  readonly trackId: number;
  readonly details: { readonly artistIds: readonly number[] } | null;
  readonly read: (id: number) => Promise<{ readonly artistIds: readonly number[] } | null>;
  readonly follow: (link: ArtistLink) => void;
  readonly unavailable: (error?: unknown) => void;
}): { readonly open: () => Promise<void> } => ({
  open: async () => {
    try {
      const details = options.details ?? (await options.read(options.trackId));
      if (details === null || details.artistIds.length === 0) {
        options.unavailable();
        return;
      }
      const link = artistLink(details.artistIds, COVERED_PATH);
      if (link !== undefined) options.follow(link);
    } catch (error) {
      options.unavailable(error);
    }
  },
});
