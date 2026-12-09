import { menuLayout, type MenuSubject } from "@wave/core";

import type { MenuCardChoice, MenuChoice } from "./MenuChoices";

/** What `MenuChoices` draws: the cards row, the list, and what waits behind More. */
export interface MenuSheet {
  readonly cards: readonly MenuCardChoice[];
  readonly entries: readonly MenuChoice[];
  readonly more: readonly MenuChoice[];
}

/** How a collection's menu plays it: Play ([shuffle] false) and its Shuffle row. */
export interface MenuSheetPlay {
  readonly run: (shuffle: boolean) => void;
  /** The Shuffle row's label. */
  readonly shuffleLabel: string;
  /** Play Next and Add to Queue, for a menu whose entries don't offer them (a YT Music album's). */
  readonly queue?: ((card: "playNext" | "addToQueue") => void) | undefined;
}

/**
 * [subject]'s menu laid out from all of its [entries], in the planner's order (Core's
 * `menuLayout`): each card runs the entry it stands for, read by that entry's label; a
 * collection's Play card and Shuffle row run [play], and its queue cards [play]'s `queue`
 * where no entry offers them. A collection with no songs is [empty].
 */
export const menuSheet = (
  subject: MenuSubject,
  entries: readonly MenuChoice[],
  { play, empty = false }: { play?: MenuSheetPlay | undefined; empty?: boolean } = {},
): MenuSheet => {
  const layout = menuLayout(subject, entries, { empty });
  return {
    cards: layout.cards.flatMap((card): MenuCardChoice[] => {
      if (card === "play")
        return play === undefined ? [] : [{ action: card, onPress: () => play.run(false) }];
      const entry = entries.find(({ action }) => action === card);
      if (entry !== undefined)
        return [{ action: card, label: entry.label, onPress: entry.onPress }];
      const queue = play?.queue;
      return (card === "playNext" || card === "addToQueue") && queue !== undefined
        ? [{ action: card, onPress: () => queue(card) }]
        : [];
    }),
    entries: layout.list.map((entry): MenuChoice =>
      "onPress" in entry
        ? entry
        : {
            action: "shuffle",
            label: play?.shuffleLabel ?? "",
            onPress: () => play?.run(true),
          },
    ),
    more: layout.more,
  };
};
