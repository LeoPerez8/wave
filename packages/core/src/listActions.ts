/**
 * The actions under a list's head: Play and Shuffle alone on one line, with
 * their labels (the list's other actions sit as icons on the line above).
 * Shuffle says the chosen shuffle's name ("Even Shuffle") when it fits
 * beside Play, and plain "Shuffle" when it doesn't, so neither label is cut.
 */

/** How Shuffle's label reads: the chosen shuffle's name, or plain Shuffle. */
export type ShuffleLabelForm = "named" | "plain";

/** What the line measured, in dp. */
export interface PlayShuffleRoom {
  /** The width the line gives its actions. */
  readonly line: number | undefined;
  /** The space between Play and Shuffle. */
  readonly gap: number;
  /** Play with its label. */
  readonly play: number | undefined;
  /** Shuffle with the chosen shuffle's name. */
  readonly shuffle: number | undefined;
}

/** Layout rounds each width to the pixel; a fit this close is a fit. */
const ROUNDING = 0.5;

/**
 * Shuffle's label form: named when Play and the named Shuffle fit on the
 * line, else plain. Null while the line or an action isn't measured yet: the
 * line waits rather than show a form it might have to leave a frame later.
 */
export const shuffleLabelForm = (room: PlayShuffleRoom): ShuffleLabelForm | null => {
  if (room.line === undefined || room.play === undefined || room.shuffle === undefined) {
    return null;
  }
  return room.play + room.gap + room.shuffle <= room.line + ROUNDING ? "named" : "plain";
};
