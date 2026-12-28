import {
  menuLayout,
  type CollectionSubject,
  type MenuSubject,
  type SongShortcut,
} from "@wave/core";

import type { MenuCardChoice, MenuChoice } from "./MenuChoices";

/** What `MenuChoices` draws: the cards row, the list, and what appears on expansion. */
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
 * How [S]'s menu is laid out: a collection's needs [play] for its Play card and Shuffle row,
 * unless it's [empty] (no songs to play); a song's or an entry's has none to give.
 */
export type MenuSheetOptions<S extends MenuSubject> = MenuSheetPlacement &
  ([S] extends [CollectionSubject]
    ? | { readonly empty?: false | undefined; readonly play: MenuSheetPlay }
      | { readonly empty: true; readonly play?: MenuSheetPlay | undefined }
    : { readonly empty?: boolean | undefined; readonly play?: MenuSheetPlay | undefined });

interface MenuSheetPlacement {
  readonly songShortcuts?: readonly SongShortcut[] | undefined;
  /** Entries that end the menu's list, never behind More (Core's `menuLayout` `last`). */
  readonly last?: readonly MenuChoice[] | undefined;
}

/**
 * [subject]'s menu laid out from all of its [entries], in the planner's order (Core's
 * `menuLayout`): each card runs the entry it stands for, read by that entry's label, and waits
 * while it does; a collection's Play card and Shuffle row run [play], and its queue cards
 * [play]'s `queue` where no entry offers them. A collection with no songs is [empty]. One laid
 * out without [play] (its kind only known at run time) offers neither Play nor Shuffle.
 */
export const menuSheet = <S extends MenuSubject>(
  subject: S,
  entries: readonly MenuChoice[],
  ...[options]: [S] extends [CollectionSubject]
    ? [options: MenuSheetOptions<S>]
    : [options?: MenuSheetOptions<S>]
): MenuSheet => {
  const {
    play,
    empty = false,
    last = [],
    songShortcuts,
  } = (options ?? {}) as MenuSheetPlacement & {
    play?: MenuSheetPlay | undefined;
    empty?: boolean;
  };
  const layout = menuLayout(subject, entries, { empty, last, songShortcuts });
  return {
    cards: layout.cards.flatMap((card): MenuCardChoice[] => {
      if (card === "play")
        return play === undefined ? [] : [{ action: card, onPress: () => play.run(false) }];
      const entry = entries.find(({ action }) => action === card);
      if (entry !== undefined)
        return [
          {
            action: card,
            label: entry.label,
            onPress: entry.onPress,
            ...(entry.waiting === true ? { waiting: true } : {}),
          },
        ];
      const queue = play?.queue;
      return (card === "playNext" || card === "addToQueue") && queue !== undefined
        ? [{ action: card, onPress: () => queue(card) }]
        : [];
    }),
    entries: layout.list.flatMap((entry): MenuChoice[] =>
      "onPress" in entry
        ? [entry]
        : play === undefined
          ? []
          : [{ action: "shuffle", label: play.shuffleLabel, onPress: () => play.run(true) }],
    ),
    more: layout.more,
  };
};
