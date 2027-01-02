import type { FollowShow, FollowedArtist } from "@wave/core";

/** The tickets Upcoming Shows draws: those not hidden whose artist is followed. */
export const ticketsToDraw = (
  cards: readonly FollowShow[],
  follows: ReadonlyMap<string, FollowedArtist>,
  hidden: ReadonlySet<string>,
): { show: FollowShow; artist: FollowedArtist }[] =>
  cards.flatMap((show) => {
    if (hidden.has(show.id)) return [];
    const artist = follows.get(show.artistKey);
    return artist ? [{ show, artist }] : [];
  });

/** The portrait's height on a ticket [cardWidth] wide. */
export const ticketPortraitHeight = (cardWidth: number): number =>
  ((cardWidth * 250) / 460) * 0.78 - 8;

/** The paddings and gaps of a ticket's left side, from its border in. */
export const TICKET = { border: 1, top: 7, text: 6, gap: 1 } as const;

/** The room a pile of two or more takes above and under its top ticket. */
export const PILE = { top: 44, bottom: 15 } as const;

/** `Text`'s body and caption lines (`--text-body`, `--text-caption` in global.css). */
const NAME_LINE = 22;
const DATE_LINE = 16;

/**
 * The least height [tickets] take, each [cardWidth] wide, without their heading: the names on
 * one line, and text no larger than the standard, so an opening's estimate errs short.
 */
export const ticketPileHeight = (tickets: number, cardWidth: number, fontScale: number): number => {
  if (tickets === 0) return 0;
  const lines = (NAME_LINE + DATE_LINE) * Math.min(1, fontScale);
  const ticket =
    TICKET.border * 2 +
    TICKET.top +
    ticketPortraitHeight(cardWidth) +
    TICKET.text * 2 +
    TICKET.gap +
    lines;
  return tickets > 1 ? PILE.top + ticket + PILE.bottom : ticket;
};
