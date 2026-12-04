/**
 * Mount the snapshot's album covers as virtual cache files in the browser's copy.
 * All app queries keep using their normal artwork joins, including playlist mosaics.
 */
export const mountArtworkCache = (exec: (sql: string) => unknown): void => {
  exec(`
    INSERT OR REPLACE INTO artwork (hash, path, thumb_path, palette)
      SELECT 'canvas-album-' || id, 'canvas-artwork:album/' || id,
        'canvas-artwork:album/' || id, '{}' FROM albums;
    UPDATE albums SET artwork_hash = 'canvas-album-' || id;
    UPDATE tracks SET artwork_hash = 'canvas-album-' || album_id;
    UPDATE artists SET artwork_hash = (
      SELECT t.artwork_hash FROM tracks t WHERE t.artist_id = artists.id ORDER BY t.id LIMIT 1
    );
  `);
};
