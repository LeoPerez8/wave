import type { PlaylistMark } from "@wave/core";

/**
 * The cover that drops into the playlist tapped in Add to Playlist, if one does. Songs with no
 * one cover, a song already there and Remove animations close the card at once instead.
 */
export const landingCover = (
  cover: string | undefined,
  { mark, reduced }: { mark: PlaylistMark | null; reduced: boolean },
): string | undefined => (reduced || mark?.trailing.kind === "check" ? undefined : cover);

/** Where a landing stands before its cover leaves the card. */
export interface LandingWait {
  /** The cover has come up in the card. */
  readonly risen: boolean;
  /** Its picture has loaded. */
  readonly ready: boolean;
  /** How many songs the playlist took: 0 when it had them or the add failed. */
  readonly added: number | undefined;
  /** It has waited as long as it may. */
  readonly late: boolean;
}

/** The cover flies only once the song is really in, and the card never waits long for either. */
export const landingStep = ({
  risen,
  ready,
  added,
  late,
}: LandingWait): "wait" | "fly" | "close" => {
  if (added === 0) return "close";
  if (risen && ready && added !== undefined) return "fly";
  return late ? "close" : "wait";
};
