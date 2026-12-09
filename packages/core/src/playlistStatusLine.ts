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

/**
 * What a playlist's status details card lists: every status that can take the line under its
 * name, plus a finished import's result and a Try Again search still running, which show only in
 * the card.
 */
export interface PlaylistStatusDetailsCandidates extends PlaylistStatusLineCandidates {
  readonly importResult?: boolean;
  readonly tryingAgain?: boolean;
}

/** Whether the playlist's menu offers its status details: only while the card has a line to show. */
export const playlistStatusDetailsOffered = (
  candidates: PlaylistStatusDetailsCandidates,
): boolean =>
  playlistStatusLine(candidates) !== null ||
  candidates.importResult === true ||
  candidates.tryingAgain === true;
