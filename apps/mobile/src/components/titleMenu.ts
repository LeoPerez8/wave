/** What a title's long press opens, as far as its ⋯ needs to know (`TitleLongPress`). */
export interface TitleCard {
  /** What the card is for, e.g. "Choose how playlists show"; TalkBack names the ⋯ with it. */
  readonly label: string;
  readonly open: () => void;
}

/** The ⋯ on a title line: there only when the title has a long-press card, opening that card (#1705). */
export const titleMenuButton = (
  titleLongPress: TitleCard | undefined,
): { readonly label: string; readonly open: () => void } | undefined =>
  titleLongPress === undefined
    ? undefined
    : { label: titleLongPress.label, open: () => titleLongPress.open() };

/** How many 48dp controls end a title line: its ⋯, then the screen's own [action]. */
export const titleLineControls = ({
  titleLongPress,
  action,
}: {
  titleLongPress: TitleCard | undefined;
  action: unknown;
}): number => (titleLongPress === undefined ? 0 : 1) + (action === undefined ? 0 : 1);
