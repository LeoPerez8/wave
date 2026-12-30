export type PlaylistQueueChange = {
  readonly playlistId: number;
  readonly itemIds: readonly number[];
  readonly removed: boolean;
};

const listeners = new Set<(event: PlaylistQueueChange) => void>();

/** Announces playlist entries removed or restored so an active queue can update its menu. */
export const announcePlaylistQueueChange = (event: PlaylistQueueChange): void => {
  for (const listener of listeners) listener(event);
};

/** Follows playlist queue changes; returns the subscription's cleanup. */
export const onPlaylistQueueChange = (
  listener: (event: PlaylistQueueChange) => void,
): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
