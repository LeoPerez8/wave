/** Stable tags for artwork that can travel between two mounted screens. */
export const albumArtworkTag = (id: number | string): string => `wave-album-${id}`;

/** The artwork address is shared by song rows and playlist mosaic cells. */
export const mosaicArtworkTag = (uri: string): string => `wave-mosaic-${encodeURIComponent(uri)}`;
