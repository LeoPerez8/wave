import type { PlaylistAbilities } from "@wave/core";

/**
 * Whether the native list (#2252) draws the playlist in a build that has it: one Wave owns alone,
 * under a sort without a date spine. It goes by the sort and not by the spine's places, which come
 * and go with a song: the lists changing places would lose the scroll.
 */
export const drawsNativeRows = ({
  abilities,
  entries,
  releaseDates,
  spine,
  members,
}: {
  readonly abilities: Pick<PlaylistAbilities, "reorder">;
  readonly entries: readonly unknown[] | undefined;
  readonly releaseDates?: object | undefined;
  readonly spine?: readonly unknown[] | undefined;
  readonly members?: readonly unknown[] | undefined;
}): boolean =>
  entries !== undefined &&
  entries.length > 0 &&
  abilities.reorder &&
  releaseDates === undefined &&
  spine === undefined &&
  members === undefined;
