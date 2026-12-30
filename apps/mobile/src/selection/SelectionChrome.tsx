import {
  CAPTION_INSET,
  drawnTextScale,
  entryDivider,
  fitActionBar,
  formatNumber,
  fullRadius,
  selectionHeading,
  selectionHeadingScale,
} from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import IconDots from "@tabler/icons-react-native/IconDots";
import { memo } from "react";
import { useWindowDimensions, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { grid } from "@/catalog/grid";
import { chrome } from "@/chrome/chrome";
import { OnFloatingChrome } from "@/chrome/onFloatingChrome";
import { TouchShield } from "@/chrome/TouchShield";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { CAPTION_SIZE, heldText, textStyle, TITLE3_SIZE } from "@/components/textVariants";
import { Glass } from "@/glass/Glass";
import { IconButton } from "@/components/IconButton";
import { pressedRect } from "@/motion/pressedRect";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { CardEntries } from "@/overlay/CardEntries";
import { useOverlayFlow } from "@/overlay/flow";
import { MenuRow } from "@/overlay/MenuRow";
import { openOverlay } from "@/overlay/overlay";
import { ACTION_ICONS, type ActionIcon } from "@/playback/actionIcons";
import type { ActionItems } from "@/playback/actionTargets";
import { useItemActions, type ActionEntry } from "@/playback/itemActions";

import {
  endSelection,
  selectAllInList,
  useIsSelecting,
  useSelectedTarget,
  useSelectionBarTarget,
  useSelectionSummary,
} from "./selection";
import { useSelectionChromeEdge } from "./selectionChromeEdges";
import { useSelectionLength } from "./useSelectionLength";

/**
 * Buttons the bar has room for, More included. Primary actions and Delete may
 * take more: a playlist's songs need seven, about 52dp each on a ~412dp phone.
 * Core's `fitActionBar` picks captions and a text size that fit them.
 */
const BAR_SLOTS = 5;

/** The heading row's gaps: before its buttons, and between them. */
const HEADING_GAP = grid.margin / 1.5;
const BUTTON_GAP = grid.margin / 3;

const CORNER = fullRadius(chrome.selectionBar);

/** A bar button's caption: Caption, coloured by its button. */
const CAPTION = textStyle("caption", { tone: "none" });

function BarButton({
  icon: Icon,
  label,
  caption = label,
  held,
  onPress,
  opensMenu = false,
  destructive = false,
}: {
  icon: ActionIcon;
  label: string;
  /** What the button says under its icon, when shorter than [label]. */
  caption?: string;
  /** The captions' size when they can't grow with the font (`fitActionBar`). */
  held: ReturnType<typeof heldText>;
  onPress: () => void;
  opensMenu?: boolean;
  destructive?: boolean;
}) {
  return (
    <IconButton
      icon={Icon}
      label={label}
      caption={caption}
      tone={destructive ? "destructive" : "accent"}
      onPress={onPress}
      opensMenu={opensMenu}
      className="flex-1"
      style={{ width: "auto", height: "auto", gap: 2, paddingHorizontal: CAPTION_INSET }}
      captionProps={{
        numberOfLines: 2,
        android_hyphenationFrequency: "normal",
        ...held,
        className: `text-center ${CAPTION.className}`,
      }}
    />
  );
}

/** The bar's overflow: the remaining entries as a card, like a long-press menu's. */
function MoreCard({ entries, close }: { entries: readonly ActionEntry[]; close: () => void }) {
  const flow = useOverlayFlow();
  return (
    <CardEntries>
      {entries.map((entry, index) => (
        <MenuRow
          key={entry.action}
          action={entry.action}
          label={entry.label}
          onPress={() => {
            close();
            entry.onPress();
          }}
          divider={entryDivider(index, entries.length, flow)}
          destructive={entry.destructive}
        />
      ))}
    </CardEntries>
  );
}

function ActionBar({
  target,
  backdropId,
  bottom,
}: {
  target: ActionItems;
  backdropId: string;
  bottom: number | undefined;
}) {
  const { language, strings } = useLocalisation();
  const insets = useSafeAreaInsets();
  const entries = useItemActions(target, { surface: "selection", finish: endSelection });
  const { width } = useWindowDimensions();
  const grown = drawnTextScale(useDrawnTextSizes(), CAPTION_SIZE);
  const { bar, more, captionScale } = fitActionBar(entries, {
    slots: BAR_SLOTS,
    width: width - grid.margin * 2,
    fontScale: grown,
    language,
  });
  const held = heldText("caption", captionScale, grown);
  // Drag-select's bottom edge zone starts above it.
  const { ref: barRef, onLayout: onBarLayout } = useSelectionChromeEdge("barTop");
  return (
    <OnFloatingChrome value>
      <View
        ref={barRef}
        onLayout={onBarLayout}
        accessibilityRole="toolbar"
        accessibilityLabel={strings.settings.selectionActions}
        pointerEvents="box-none"
        className="absolute flex-row"
        style={{
          left: grid.margin,
          right: grid.margin,
          bottom: bottom ?? insets.bottom + chrome.gap,
          height: chrome.selectionBar,
        }}
      >
        <Glass backdropId={backdropId} cornerRadius={CORNER} />
        <TouchShield />
        {bar.map(({ entry, caption }) => (
          <BarButton
            key={entry.action}
            icon={ACTION_ICONS[entry.action]}
            label={entry.label}
            caption={caption}
            held={held}
            onPress={entry.onPress}
            destructive={entry.destructive}
          />
        ))}
        {more.length > 0 && (
          <BarButton
            icon={IconDots}
            label={strings.settings.more}
            held={held}
            opensMenu
            onPress={() =>
              openOverlay({
                label: strings.settings.moreActions,
                anchor: pressedRect(),
                render: (close) => <MoreCard entries={more} close={close} />,
              })
            }
          />
        )}
      </View>
    </OnFloatingChrome>
  );
}

/**
 * The floating glass selection bar, in place of the mini player and tab bar
 * while a list is selecting: the same actions as the items' long-press menu
 * (the shared list in `itemActions`), acting on the checked items in list
 * order, after which selection mode ends. Overflow goes behind More. It sits
 * [bottom] above its parent's foot, by default the screens' chrome gap over
 * the system bar.
 */
export function SelectionBar({ backdropId, bottom }: { backdropId: string; bottom?: number }) {
  const target = useSelectionBarTarget();
  if (target === null) return null;
  return <ActionBar target={target} backdropId={backdropId} bottom={bottom} />;
}

/**
 * The selection's heading row: the count ("12 selected", "3 albums"), All
 * ("Tudo", short so the count fits at large text; TalkBack hears "Select All"; unless the list
 * has none, as Home) and Done. Placed by its caller ([style]): the screens' header
 * (`SelectionHeader`) or Now Playing's (`NowPlayingSelectionChrome`).
 */
export function SelectionHeaderRow({ style }: { style?: StyleProp<ViewStyle> }) {
  const { language, strings } = useLocalisation();
  const summary = useSelectionSummary();
  const target = useSelectedTarget();
  const length = useSelectionLength(target);
  const { width } = useWindowDimensions();
  const sizes = useDrawnTextSizes();
  if (summary === null) return null;
  // Songs say "12 selected" ("12 selecionadas"); a mix (songs with albums) counts in the masculine
  // ("12 selecionados"), álbum being masculine; other kinds name themselves ("3 albums").
  const count =
    target === null || target.kind === "track"
      ? strings.library.selected(summary.count)
      : target.kind === "mixed"
        ? strings.settings.selected(formatNumber(language, summary.count), summary.count)
        : strings.library.kindCounts[target.kind](target.items.length);
  const heading = selectionHeading(count, length, strings.library);
  const buttons = [strings.settings.done];
  if (summary.selectAll) buttons.push(strings.library.selectAllShort);
  const scale = selectionHeadingScale(heading.text, {
    width: width - grid.margin * 2,
    buttons,
    gaps: HEADING_GAP + BUTTON_GAP * (buttons.length - 1),
    sizes,
  });
  const held = heldText("title3", scale, drawnTextScale(sizes, TITLE3_SIZE));
  return (
    // One line: the heading takes what All and Done leave and wraps under itself (the length
    // drops below the count), so Done never leaves the row at large text. Two lines keep their size
    // at font scale 1, so the row stays within the header it covers (Core's `selectionHeadingScale`).
    <View
      className="flex-row items-center"
      style={[{ minHeight: 48, paddingHorizontal: grid.margin, columnGap: HEADING_GAP }, style]}
    >
      <Text
        accessibilityRole="header"
        accessibilityLiveRegion="polite"
        accessibilityLabel={heading.label}
        variant="title3"
        weight={500}
        allowFontScaling={held?.allowFontScaling}
        style={[{ flex: 1, minWidth: 0 }, held?.style]}
      >
        {heading.text}
      </Text>
      <View className="flex-row items-center" style={{ columnGap: BUTTON_GAP }}>
        {summary.selectAll && (
          <TextButton
            label={strings.library.selectAllShort}
            accessibilityLabel={strings.library.selectAll}
            disabled={summary.all}
            onPress={selectAllInList}
          />
        )}
        <TextButton label={strings.settings.done} onPress={endSelection} />
      </View>
    </View>
  );
}

/** The top of the screen while a list is selecting: `SelectionHeaderRow` over the screen's own header. */
function SelectionHeader() {
  const insets = useSafeAreaInsets();
  const selecting = useIsSelecting();
  // Drag-select's top edge zone starts under it, however many lines its heading takes.
  const { ref: headerRef, onLayout: onHeaderLayout } = useSelectionChromeEdge("headerBottom");
  if (!selecting) return null;
  return (
    <View
      ref={headerRef}
      onLayout={onHeaderLayout}
      className="absolute left-0 right-0 top-0 bg-background"
      style={{ paddingTop: insets.top + 4 }}
    >
      <SelectionHeaderRow />
    </View>
  );
}

/**
 * Selection mode's chrome: the header on top and the action bar at the bottom.
 * Memoized: the layouts holding it render on navigation, and it needn't.
 */
export const SelectionChrome = memo(function SelectionChrome({
  backdropId,
}: {
  backdropId: string;
}) {
  return (
    <>
      <SelectionHeader />
      <SelectionBar backdropId={backdropId} />
    </>
  );
});
