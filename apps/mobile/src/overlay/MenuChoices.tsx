import { entryDivider, type PlayCard, RADIUS, ICON } from "@wave/core";
import IconDots from "@tabler/icons-react-native/IconDots";
import { useState } from "react";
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
import { useLightSlideToChoose } from "./useSlideToChoose";

/** One row of a menu's list. */
export interface MenuChoice {
  /** What it does, which picks its icon. */
  readonly action: MenuAction;
  readonly label: string;
  readonly onPress: () => void;
  /** Deletes something for good: drawn in the destructive colour. */
  readonly destructive?: boolean | undefined;
  /** A short word on the row's right, after the label (a Look's "4 of 20 published"). */
  readonly detail?: string | undefined;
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

/** A play card: the action's icon over its short label, in the menu's ink. */
function PlayCardButton({
  action,
  onPress,
  accessibilityHint,
}: {
  action: PlayCard;
  onPress: () => void;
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
      iconSize={ICON.choice.size}
      strokeWidth={ICON.choice.stroke}
      fillOpacity={CARD_FILL}
      depth={0.04}
      onPress={onPress}
      accessibilityHint={accessibilityHint}
      style={{
        width: undefined,
        height: undefined,
        minHeight: grid.row + CELL * 2,
        borderRadius: RADIUS.choice,
        paddingVertical: CELL * 1.5,
        paddingHorizontal: CELL / 2,
        gap: CELL / 2,
      }}
      captionVariant="footnote"
      captionProps={{ numberOfLines: 2, className: "text-center" }}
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
 * card or an entry and lift to run it; the list's one highlight washes the
 * one under it meanwhile, so the slide renders no row. [accessibilityHint] follows every choice's label for screen
 * readers (Settings' sample menu says its items only close it).
 */
export function MenuChoices({
  cards,
  entries: entriesIn,
  accessibilityHint,
}: {
  cards: readonly PlayCardChoice[];
  entries: readonly MenuChoice[];
  accessibilityHint?: string | undefined;
}) {
  const allEntries = entriesIn;
  // Mock (compact sheet): quick actions join the play cards as icon cards; rare ones wait
  // behind More, which opens them in place.
  const { strings } = useLocalisation();
  const [expanded, setExpanded] = useState(false);
  const quick = allEntries.filter((entry) => QUICK.has(entry.action));
  const rest = allEntries.filter((entry) => !QUICK.has(entry.action));
  const common = rest.filter((entry) => !RARE.has(entry.action));
  const rare = rest.filter((entry) => RARE.has(entry.action));
  const entries = expanded || rare.length <= 1 ? rest : common;
  const more = !expanded && rare.length > 1;
  // Cards first, then the entries, by one index.
  const { highlight, trackEntry, trackList } = useLightSlideToChoose(
    (index) =>
      index < cards.length
        ? cards[index]?.onPress()
        : entries[index - cards.length]?.waiting === true
          ? undefined
          : entries[index - cards.length]?.onPress(),
    (index) => (index < cards.length ? RADIUS.choice : CELL),
  );
  const flow = useOverlayFlow();

  return (
    <View
      ref={trackList}
      collapsable={false}
      // Reversed on screen only: the views (and so screen readers) keep cards, then entries.
      style={{ flexShrink: 1, flexDirection: flow === "up" ? "column-reverse" : "column" }}
    >
      {highlight}
      {cards.length + quick.length > 0 && (
        <View className="flex-row" style={{ gap: CELL, paddingVertical: CELL }}>
          {cards.map((card, index) => (
            <View key={card.action} ref={trackEntry(index)} collapsable={false} style={{ flex: 1 }}>
              <PlayCardButton
                action={card.action}
                onPress={card.onPress}
                accessibilityHint={accessibilityHint}
              />
            </View>
          ))}
          {quick.map((entry) => (
            <View key={entry.action} style={{ flex: 1 }}>
              <QuickCard entry={entry} />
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
                accessibilityHint={accessibilityHint}
              />
            ) : entry.action === "shuffle" ? (
              <ShuffleRow
                action={entry.action}
                label={entry.label.includes(" · ") ? entry.label : undefined}
                onPress={entry.onPress}
                divider={entryDivider(index, entries.length, flow)}
                accessibilityHint={accessibilityHint}
              />
            ) : (
              <MenuRow
                action={entry.action}
                label={entry.label}
                onPress={entry.onPress}
                divider={entryDivider(index, entries.length, flow)}
                destructive={entry.destructive === true}
                detail={entry.detail}
                accessibilityHint={accessibilityHint}
              />
            )}
          </View>
        ))}
        {more && (
          <MenuRow
            icon={IconDots}
            label={strings.library.more}
            onPress={() => setExpanded(true)}
            divider={false}
          />
        )}
      </CardEntries>
    </View>
  );
}

/** Mock: entries drawn as cards beside the play cards. */
const QUICK: ReadonlySet<MenuAction> = new Set([
  "addToPlaylist",
  "favorite",
  "unfavorite",
  "share",
] as MenuAction[]);
/** Mock: entries behind More. */
const RARE: ReadonlySet<MenuAction> = new Set([
  "fixSong",
  "fixSongs",
  "editSong",
  "releaseDate",
  "select",
  "delete",
  "removeFromLibrary",
  "dislike",
  "removeDislike",
] as MenuAction[]);

/** Mock: a quick entry as a card, its icon over a one-line label. */
function QuickCard({ entry }: { entry: MenuChoice }) {
  const Icon = ACTION_ICONS[entry.action];
  return (
    <IconButton
      icon={Icon}
      label={entry.label}
      caption={entry.label}
      tone="on-glass"
      iconSize={ICON.choice.size}
      strokeWidth={ICON.choice.stroke}
      fillOpacity={CARD_FILL}
      depth={0.04}
      onPress={entry.onPress}
      style={{
        width: undefined,
        height: undefined,
        minHeight: grid.row + CELL * 2,
        borderRadius: RADIUS.choice,
        paddingVertical: CELL * 1.5,
        paddingHorizontal: CELL / 2,
        gap: CELL / 2,
      }}
      captionVariant="footnote"
      captionProps={{ numberOfLines: 2, className: "text-center" }}
    />
  );
}

/** What a menu entry that draws its own label hands its row. */
type EntryProps = Pick<MenuRowProps, "onPress" | "divider" | "accessibilityHint"> & {
  action: MenuAction;
  label?: string | undefined;
};

/**
 * The playing song's card's Sleep Timer entry: its label says how long a
 * running timer has left (`useSleepTimerEntryLabel`). The clock ticks in this
 * row alone, so the rest of the card isn't drawn again each second.
 */
function SleepTimerRow(props: EntryProps) {
  return <MenuRow {...props} label={useSleepTimerEntryLabel()} />;
}

/**
 * A collection's Shuffle entry, drawn as the shuffle kind chosen names it. Only a collection's
 * menu has one, so only it follows the saved kind (#1642).
 */
function ShuffleRow({ label, ...props }: EntryProps) {
  const shuffle = useShuffleControl();
  return <MenuRow {...props} icon={shuffle.icon} label={label ?? shuffle.label} />;
}
