/** Statuses that can compete for the single line under a playlist's furniture. */
export interface PlaylistStatusLineCandidates {
  readonly importProgress?: boolean;
  readonly downloadProgress?: boolean;
  readonly ytMusicRead?: boolean;
  readonly unavailableTryAgain?: boolean;
  readonly releaseDates?: boolean;
  readonly privateCopyNotice?: boolean;
}

export type PlaylistStatusLine = keyof PlaylistStatusLineCandidates;

/** The most urgent playlist status to show, or null when the head has none. */
export const playlistStatusLine = (
  candidates: PlaylistStatusLineCandidates,
): PlaylistStatusLine | null => {
  if (candidates.importProgress) return "importProgress";
  if (candidates.downloadProgress) return "downloadProgress";
  if (candidates.ytMusicRead) return "ytMusicRead";
  if (candidates.unavailableTryAgain) return "unavailableTryAgain";
  if (candidates.releaseDates) return "releaseDates";
  if (candidates.privateCopyNotice) return "privateCopyNotice";
  return null;
};
