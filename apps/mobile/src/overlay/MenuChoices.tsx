import IconDots from "@tabler/icons-react-native/IconDots";
import {
  drawnTextScale,
  entryDivider,
  fitMenuCards,
  isPlayCard,
  isSongRemoval,
  type MenuCard,
  RADIUS,
  ICON,
} from "@wave/core";
import { useContext, useLayoutEffect, useState, type ReactNode, type ContextType } from "react";
import { View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { SheetExpansionContext, SheetDragContext, type SheetDrag } from "./sheetDrag";

import { CELL, grid } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { IconButton } from "@/components/IconButton";
import { countInteraction } from "@/lib/interactionCounts";
import { FOOTNOTE_SIZE, heldText } from "@/components/textVariants";
import { useDimming } from "@/motion/useDimming";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { useShuffleControl } from "@/nowPlaying/ShuffleMenu";
import { ACTION_ICONS, type MenuAction } from "@/playback/actionIcons";

import { CardEntries } from "./CardEntries";
import { useOverlayFlow } from "./flow";
import { OverlayContentWidth } from "./overlay";
import type { MenuDestination } from "@/playback/menuDestinations";

import { MenuRow, type MenuRowProps } from "./MenuRow";

/** One row of a menu's list. */
export interface MenuChoice {
  /** What it does, which picks its icon. */
  readonly action: MenuAction;
  readonly label: string;
  readonly onPress: () => void;
  /** Deletes something for good: drawn in the destructive colour. */
  readonly destructive?: boolean | undefined;
  /** A choice with a visible check and a selected state for TalkBack. */
  readonly selected?: boolean | undefined;
  /** A short word on the row's right, after the label (a Look's "4 of 20 published"). */
  readonly detail?: string | undefined;
  /** Supporting text under the label, read as the action's hint. */
  readonly line?: string | undefined;
  /**
   * A reserved slot's row still waiting for its read, or left empty by it (#1644): it keeps
   * its place, faded, and a finger on it chooses nothing.
   */
  readonly waiting?: boolean | undefined;
  /** The reserved slot it fills, the same before and after its read: the row settles in place. */
  readonly slot?: string | undefined;
  /** A song's Go to Album or Go to Artist: where it leads, under its label (#2377). */
  readonly destination?: MenuDestination | undefined;
}

/** Separate adjacent groups without adding rows or disturbing the sheet's measured height. */
function group({ action, destructive }: MenuChoice) {
  if (destructive || isSongRemoval(action)) return "removal";
  switch (action) {
    case "play":
    case "playNext":
    case "addToQueue":
    case "magicQueue":
    case "shuffle":
    case "repeat":
    case "lyrics":
      return "playback";
    case "goToAlbum":
    case "goToArtist":
    case "showInPlaylists":
    case "related":
      return "navigation";
    case "removeFromPlaylists":
    case "deletePlaylist":
    case "leavePlaylist":
      return "removal";
    default:
      return "tools";
  }
}

const NO_MORE: readonly MenuChoice[] = [];

/** How faded a waiting row is drawn. */
const WAITING_OPACITY = 0.4;

/** Each card's share of their row. */
const CARD_SHARE = { flex: 1 } as const;

type ReservedProps = {
  waiting: boolean;
  style?: { readonly flex: number } | undefined;
  children: ReactNode;
};

/**
 * A row or card that may wait for its read (#1644): faded and untouchable, and it lights up in
 * place as it settles. One that never waits costs no animation.
 */
function Reserved(props: ReservedProps) {
  const [waited] = useState(props.waiting);
  if (waited) return <Settling {...props} />;
  return (
    <View
      style={[props.style, props.waiting && { opacity: WAITING_OPACITY }]}
      pointerEvents={props.waiting ? "none" : "auto"}
    >
      {props.children}
    </View>
  );
}

function Settling({ waiting, style, children }: ReservedProps) {
  const faded = useDimming(waiting, WAITING_OPACITY);
  return (
    <Animated.View style={[style, faded]} pointerEvents={waiting ? "none" : "auto"}>
      {children}
    </Animated.View>
  );
}

/** One of a menu's cards, in their row before the list: a play card or a quick one (Core's `menuLayout`). */
export interface MenuCardChoice {
  readonly action: MenuCard;
  /** What screen readers read: the entry's own label; else the catalogue's full one. */
  readonly label?: string | undefined;
  readonly onPress: () => void;
  /** The entry it stands for still waits (`MenuChoice`'s `waiting`): faded, and a finger on it chooses nothing. */
  readonly waiting?: boolean | undefined;
}

/** A card's fill: a wash of the card's ink, which shows on glass in any theme, as its dividers do. */
const CARD_FILL = 0.08;

/** Room on each side of a card's caption. */
const CARD_INSET = CELL / 2;

/**
 * A menu card: the action's icon over its short [caption] (`fitMenuCards`), in the menu's ink.
 * Screen readers read its full [label].
 */
function MenuCardButton({
  action,
  label: own,
  caption,
  held,
  onPress,
  accessibilityHint,
}: Omit<MenuCardChoice, "waiting"> & {
  caption: string | undefined;
  /** The captions' size when it isn't the font's. */
  held: ReturnType<typeof heldText>;
  accessibilityHint: string | undefined;
}) {
  const Icon = ACTION_ICONS[action];
  const { itemActions } = useLocalisation().strings;
  const label =
    own ?? (isPlayCard(action) ? itemActions.playLabels[action] : itemActions.labels[action]);
  return (
    <IconButton
      icon={Icon}
      label={label}
      caption={caption}
      tone="on-glass"
      iconSize={ICON.choice.size}
      strokeWidth={ICON.choice.stroke}
      fillOpacity={CARD_FILL}
      depth={0.04}
      onPress={() => {
        countInteraction("menuAction");
        onPress();
      }}
      accessibilityHint={accessibilityHint}
      style={{
        width: "auto",
        height: "auto",
        minHeight: grid.row + CELL * 2,
        borderRadius: RADIUS.choice,
        paddingVertical: CELL * 1.5,
        paddingHorizontal: CARD_INSET,
        gap: CELL / 2,
      }}
      captionVariant="footnote"
      captionProps={{
        numberOfLines: 2,
        android_hyphenationFrequency: "normal",
        ...held,
        className: "text-center",
      }}
    />
  );
}

/**
 * What a long-press menu offers under its heading: its [cards] in one row of
 * equal-width cards, then its [entries] as list rows (Shuffle drawn as the
 * shuffle kind chosen names it), then the [more] entries revealed by pulling
 * the sheet up. A menu's sheet runs them top to bottom; a floating card
 * opened above its button runs them up from its bottom edge, nearest the
 * finger. A long press opens the menu and lifting the finger leaves it open
 * to tap. [accessibilityHint] follows every choice's label for screen
 * readers (Settings' sample menu says its items only close it).
 */
export function MenuChoices({
  cards,
  entries: common,
  more = NO_MORE,
  accessibilityHint,
}: {
  cards: readonly MenuCardChoice[];
  entries: readonly MenuChoice[];
  more?: readonly MenuChoice[] | undefined;
  accessibilityHint?: string | undefined;
}) {
  const flow = useOverlayFlow();
  const { language, strings } = useLocalisation();
  const grown = drawnTextScale(useDrawnTextSizes(), FOOTNOTE_SIZE);
  const width = useContext(OverlayContentWidth);
  const { captions, captionScale } = fitMenuCards(
    cards.map(({ action }) => action),
    {
      room: (width - CELL * (cards.length - 1)) / cards.length - CARD_INSET * 2,
      fontScale: grown,
      language,
    },
  );
  const held = heldText("footnote", captionScale, grown);
  const [expanded, setExpanded] = useState(false);
  const sheet = useContext(SheetExpansionContext);
  const register = sheet?.register;
  const expandable = sheet !== null && more.length > 0;
  useLayoutEffect(() => {
    if (!register || !expandable) return;
    register(true);
    return () => register(false);
  }, [expandable, register]);
  const [atTop, setAtTop] = useState(true);
  const followTop = (top: boolean) => {
    setAtTop(top);
    sheet?.scrolled.set(!top);
  };
  const drag = useContext(SheetDragContext);
  // The Worklets transform cannot compile object spreads inside gesture configs.
  const panConfig: SheetDrag = Object.assign({}, drag, {
    enabled: atTop && !!drag,
    // Release an upward drag to the native scroll view once the sheet is open.
    failOffsetY: [expandable && !sheet.expanded ? -1_000_000 : -CELL, 1_000_000],
  } satisfies SheetDrag);
  const pan = usePanGesture(panConfig);
  const showsMore = !sheet && !expanded && more.length > 0;
  const entries = expanded || expandable ? [...common, ...more] : common;
  const rows = entries.length + (showsMore ? 1 : 0);

  const divider = (entry: MenuChoice, index: number) => {
    if (!sheet) return entryDivider(index, rows, flow);
    const next = entries[index + 1];
    return next !== undefined && group(entry) !== group(next);
  };

  const items = entries.map((entry, index) => (
    <Reserved key={entry.slot ?? entry.action} waiting={entry.waiting === true}>
      {entry.action === "shuffle" ? (
        <ShuffleRow
          action={entry.action}
          label={entry.label.includes(" · ") ? entry.label : undefined}
          onPress={entry.onPress}
          divider={divider(entry, index)}
          accessibilityHint={accessibilityHint}
        />
      ) : (
        <MenuRow
          action={entry.action}
          label={entry.label}
          onPress={entry.onPress}
          divider={divider(entry, index)}
          destructive={entry.destructive === true}
          selected={entry.selected}
          detail={entry.detail}
          line={entry.line}
          destination={entry.destination}
          accessibilityHint={accessibilityHint}
        />
      )}
    </Reserved>
  ));
  const choices = (
    <View
      // Reversed on screen only: the views (and so screen readers) keep cards, then entries.
      style={{ flexShrink: 1, flexDirection: flow === "up" ? "column-reverse" : "column" }}
    >
      {cards.length > 0 && (
        <View className="flex-row" style={{ gap: CELL, paddingVertical: CELL }}>
          {cards.map(({ waiting, ...card }, index) => (
            <Reserved key={card.action} waiting={waiting === true} style={CARD_SHARE}>
              <MenuCardButton
                {...card}
                caption={captions[index]}
                held={held}
                accessibilityHint={accessibilityHint}
              />
            </Reserved>
          ))}
        </View>
      )}
      <CardEntries sheetPan={sheet ? pan : undefined} onAtTopChange={sheet ? followTop : undefined}>
        {expandable ? (
          <>
            {items.slice(0, common.length)}
            <ExtraRows sheet={sheet}>{items.slice(common.length)}</ExtraRows>
          </>
        ) : (
          items
        )}
        {showsMore && (
          <MenuRow
            key="more"
            icon={IconDots}
            label={strings.library.more}
            onPress={() => setExpanded(true)}
            divider={entryDivider(entries.length, rows, flow)}
            accessibilityHint={strings.itemActions.moreHint}
          />
        )}
      </CardEntries>
    </View>
  );
  return sheet ? <GestureDetector gesture={pan}>{choices}</GestureDetector> : choices;
}

const PEEK = CELL * 4;

/** Clip the first extra row until expanded. Its full list measures itself even with large text. */
function ExtraRows({
  sheet,
  children,
}: {
  sheet: NonNullable<ContextType<typeof SheetExpansionContext>>;
  children: ReactNode;
}) {
  const { expanded, reveal, travel } = sheet;
  const style = useAnimatedStyle(() => ({
    height: PEEK + reveal.get() * travel.get(),
    opacity: 0.32 + 0.68 * Math.min(1, reveal.get() * 3),
  }));
  return (
    <Animated.View
      style={[{ overflow: "hidden" }, style]}
      pointerEvents={expanded ? "auto" : "none"}
      accessibilityElementsHidden={!expanded}
      importantForAccessibility={expanded ? "auto" : "no-hide-descendants"}
    >
      <View
        style={{ flexShrink: 0 }}
        onLayout={(event) => travel.set(Math.max(1, event.nativeEvent.layout.height - PEEK))}
      >
        {children}
      </View>
    </Animated.View>
  );
}

/** What a menu entry that draws its own label hands its row. */
type EntryProps = Pick<MenuRowProps, "onPress" | "divider" | "accessibilityHint"> & {
  action: MenuAction;
  label?: string | undefined;
};

/**
 * A collection's Shuffle entry, drawn as the shuffle kind chosen names it. Only a collection's
 * menu has one, so only it follows the saved kind (#1642).
 */
function ShuffleRow({ label, ...props }: EntryProps) {
  const shuffle = useShuffleControl();
  return <MenuRow {...props} icon={shuffle.icon} label={label ?? shuffle.label} />;
}
