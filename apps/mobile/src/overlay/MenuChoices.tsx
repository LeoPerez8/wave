import { entryDivider, type PlayCard } from "@wave/core";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { IconButton } from "@/components/IconButton";
import { useShuffleControl } from "@/nowPlaying/ShuffleMenu";
import { useSleepTimerEntryLabel } from "@/nowPlaying/SleepTimer";
import { ACTION_ICONS, type MenuAction } from "@/playback/actionIcons";

import { CardEntries } from "./CardEntries";
import { useOverlayFlow } from "./flow";
import { MenuRow, type MenuRowProps } from "./MenuRow";
import { useSlideToChoose } from "./useSlideToChoose";

/** One row of a menu's list. */
export interface MenuChoice {
  /** What it does, which picks its icon. */
  readonly action: MenuAction;
  readonly label: string;
  readonly onPress: () => void;
  /** Deletes something for good: drawn in the destructive colour. */
  readonly destructive?: boolean | undefined;
  /**
   * A reserved slot's row still waiting for its read, or left empty by it (#1644): it keeps
   * its place, faded, and a finger on it chooses nothing.
   */
  readonly waiting?: boolean | undefined;
}

/** How faded a waiting row is drawn. */
const WAITING_OPACITY = 0.4;

/** One of a menu's play cards, in their row nearest the finger (Core's `menuLayout`). */
export interface PlayCardChoice {
  readonly action: PlayCard;
  readonly onPress: () => void;
}

/** A card's fill: a wash of the card's ink, which shows on glass in any theme, as its dividers do. */
const CARD_FILL = 0.08;
const CARD_RADIUS = CELL * 1.5;
const CARD_ICON = 24;
const CARD_STROKE = 1.75;

/** A play card: the action's icon over its short label, in the menu's ink. */
function PlayCardButton({
  action,
  onPress,
  highlighted,
  accessibilityHint,
}: {
  action: PlayCard;
  onPress: () => void;
  highlighted: boolean;
  accessibilityHint: string | undefined;
}) {
  const Icon = ACTION_ICONS[action];
  const label = useLocalisation().strings.itemActions.playLabels[action];
  return (
    <IconButton
      icon={Icon}
      label={label}
      caption={label}
      tone="on-glass"
      iconSize={CARD_ICON}
      strokeWidth={CARD_STROKE}
      fillOpacity={CARD_FILL}
      depth={0.04}
      onPress={onPress}
      highlighted={highlighted}
      accessibilityHint={accessibilityHint}
      style={{
        width: undefined,
        height: undefined,
        minHeight: grid.row + CELL * 2,
        borderRadius: CARD_RADIUS,
        paddingVertical: CELL * 1.5,
        paddingHorizontal: CELL / 2,
        gap: CELL / 2,
      }}
      captionProps={{ numberOfLines: 2, className: "text-center font-sans text-footnote" }}
    />
  );
}

/**
 * What a long-press menu offers under its heading: its play [cards] in one
 * row of equal-width cards, then its [entries] as list rows (Shuffle drawn as
 * the shuffle kind chosen names it, Sleep Timer with the time a running timer
 * has left), all run from the edge nearest the finger
 * that opened the card: the cards on top and the entries down from them, or,
 * when the card opened above the finger, the cards at its bottom edge and the
 * entries up from them. The finger that long-pressed the row can slide onto a
 * card or an entry and lift to run it; the one under it shows pressed
 * meanwhile. [accessibilityHint] follows every choice's label for screen
 * readers (Settings' sample menu says its items only close it).
 */
export function MenuChoices({
  cards,
  entries,
  accessibilityHint,
}: {
  cards: readonly PlayCardChoice[];
  entries: readonly MenuChoice[];
  accessibilityHint?: string | undefined;
}) {
  // Cards first, then the entries, by one index.
  const { underFinger, trackEntry, trackList } = useSlideToChoose((index) =>
    index < cards.length
      ? cards[index]?.onPress()
      : entries[index - cards.length]?.waiting === true
        ? undefined
        : entries[index - cards.length]?.onPress(),
  );
  const flow = useOverlayFlow();
  const shuffle = useShuffleControl();

  return (
    <View
      ref={trackList}
      collapsable={false}
      // Reversed on screen only: the views (and so screen readers) keep cards, then entries.
      style={{ flexShrink: 1, flexDirection: flow === "up" ? "column-reverse" : "column" }}
    >
      {cards.length > 0 && (
        <View className="flex-row" style={{ gap: CELL, paddingVertical: CELL }}>
          {cards.map((card, index) => (
            <View key={card.action} ref={trackEntry(index)} collapsable={false} style={{ flex: 1 }}>
              <PlayCardButton
                action={card.action}
                onPress={card.onPress}
                highlighted={index === underFinger}
                accessibilityHint={accessibilityHint}
              />
            </View>
          ))}
        </View>
      )}
      {/* The first entry sits nearest the finger, whichever side of the row the card opened on. */}
      <CardEntries>
        {entries.map((entry, index) => (
          <View
            // A waiting row may stand for the entry the row above settled to.
            key={entry.waiting === true ? `${entry.action}:waiting` : entry.action}
            ref={trackEntry(cards.length + index)}
            collapsable={false}
            style={entry.waiting === true ? { opacity: WAITING_OPACITY } : undefined}
            pointerEvents={entry.waiting === true ? "none" : "auto"}
          >
            {entry.action === "sleepTimer" ? (
              <SleepTimerRow
                action={entry.action}
                onPress={entry.onPress}
                divider={entryDivider(index, entries.length, flow)}
                highlighted={cards.length + index === underFinger}
                accessibilityHint={accessibilityHint}
              />
            ) : (
              <MenuRow
                action={entry.action}
                icon={entry.action === "shuffle" ? shuffle.icon : undefined}
                label={entry.action === "shuffle" ? shuffle.label : entry.label}
                onPress={entry.onPress}
                divider={entryDivider(index, entries.length, flow)}
                highlighted={entry.waiting !== true && cards.length + index === underFinger}
                destructive={entry.destructive === true}
                accessibilityHint={accessibilityHint}
              />
            )}
          </View>
        ))}
      </CardEntries>
    </View>
  );
}

/**
 * The playing song's card's Sleep Timer entry: its label says how long a
 * running timer has left (`useSleepTimerEntryLabel`). The clock ticks in this
 * row alone, so the rest of the card isn't drawn again each second.
 */
function SleepTimerRow(props: Omit<MenuRowProps, "label">) {
  return <MenuRow {...props} label={useSleepTimerEntryLabel()} />;
}
