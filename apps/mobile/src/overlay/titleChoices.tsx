import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import { ICON, entryDivider, type OverlayRect } from "@wave/core";
import type { ComponentType } from "react";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { Press } from "@/motion/Press";
import { pressedRect } from "@/motion/pressedRect";
import { useThemeColor } from "@/theme/useThemeColor";

import { CardEntries } from "./CardEntries";
import { useOverlayFlow } from "./flow";
import { openOverlay } from "./overlay";
import { useSlideToChoose } from "./useSlideToChoose";

/** A later group's head sits this far from the group before it: a menu's 40dp between sections. */
const GROUP_GAP = CELL * 5;

/** One entry of a title's choice card. */
export interface TitleChoice<T> {
  readonly value: T;
  readonly label: string;
}

/** A group of a title's choice card: one setting's choices, [current] checked. */
interface TitleChoiceGroup<T> {
  /** Names the group, over its entries ("Sort by"); the card's first group goes without. */
  readonly heading?: string | undefined;
  readonly choices: readonly TitleChoice<T>[];
  readonly current: T;
  readonly choose: (value: T) => void;
}

/** A card entry, its setting's type erased so groups of different settings sit together. */
interface CardChoice {
  readonly label: string;
  readonly selected: boolean;
  readonly choose: () => void;
}

/**
 * A last row of a title's choice card that opens another card in its place,
 * at the same title (Playlists' Smart playlists, "2 in Playlists" on its right).
 */
export interface TitleCardLink {
  readonly label: string;
  /** What its right says, drawn live while the card is open. */
  readonly Detail?: ComponentType | undefined;
  /** Opens the other card at [anchor], where this one was. */
  readonly open: (anchor: OverlayRect | undefined) => void;
}

/** A group as the card draws it (`titleChoiceGroup` makes one). */
export interface CardGroup {
  readonly heading: string | undefined;
  readonly entries: readonly CardChoice[];
}

/** [group] as a group of a title's choice card, for `openTitleChoiceGroups`. */
export const titleChoiceGroup = <T,>({
  heading,
  choices,
  current,
  choose,
}: TitleChoiceGroup<T>): CardGroup => ({
  heading,
  entries: choices.map((choice) => ({
    label: choice.label,
    selected: Object.is(choice.value, current),
    choose: () => choose(choice.value),
  })),
});

/**
 * The choice card: each group's entries in order, its current one checked,
 * under its heading, then [link]'s row when there is one. Slide to choose runs
 * across every group.
 */
function ChoiceCard({
  groups,
  link,
  anchor,
  close,
}: {
  groups: readonly CardGroup[];
  link: TitleCardLink | undefined;
  anchor: OverlayRect | undefined;
  close: () => void;
}) {
  const all = groups.flatMap((group) => group.entries);
  const pick = (index: number) => {
    const entry = all[index];
    if (entry === undefined) return;
    close();
    entry.choose();
  };
  const { underFinger, trackEntry, trackList } = useSlideToChoose(pick);
  const flow = useOverlayFlow();
  // Where each group's entries start among all of them.
  const starts = groups.map((_, index) =>
    groups.slice(0, index).reduce((sum, group) => sum + group.entries.length, 0),
  );
  // No heading for the first group: the highlighted title says what the card is about, as a row does for its menu.
  // Flat children, so a card running up mirrors every group as it mirrors a single one.
  return (
    <CardEntries listRef={trackList}>
      {groups.flatMap((group, groupIndex) => {
        const start = starts[groupIndex] ?? 0;
        const heading =
          group.heading === undefined
            ? []
            : [
                <View
                  key={`heading:${group.heading}`}
                  // Running up mirrors the groups, so the gaps swap to keep the head on its own group.
                  style={
                    flow === "up"
                      ? { paddingTop: CELL, paddingBottom: GROUP_GAP }
                      : { paddingTop: GROUP_GAP, paddingBottom: CELL }
                  }
                >
                  <CatalogLine header>{group.heading}</CatalogLine>
                </View>,
              ];
        const entries = group.entries.map((entry, index) => (
          <View key={entry.label} ref={trackEntry(start + index)} collapsable={false}>
            <CardChoiceRow
              label={entry.label}
              selected={entry.selected}
              divider={entryDivider(index, group.entries.length, flow)}
              highlighted={start + index === underFinger}
              onPress={() => pick(start + index)}
            />
          </View>
        ));
        return [...heading, ...entries];
      })}
      {link !== undefined && (
        <View
          key={`link:${link.label}`}
          style={flow === "up" ? { paddingBottom: CELL } : { paddingTop: CELL }}
        >
          <LinkRow
            link={link}
            onPress={() => {
              close();
              link.open(anchor);
            }}
          />
        </View>
      )}
    </CardEntries>
  );
}

/** A card's row that opens another card: its label, its detail and a chevron. */
function LinkRow({ link, onPress }: { link: TitleCardLink; onPress: () => void }) {
  const secondary = useThemeColor("secondary");
  const { Detail } = link;
  return (
    <Press accessibilityRole="button" opensMenu onPress={onPress} haptic="selection">
      <View className="flex-row items-center" style={{ minHeight: grid.row, gap: CELL }}>
        <Text variant="body" className="flex-1">
          {link.label}
        </Text>
        {Detail !== undefined && <Detail />}
        <IconChevronRight
          size={ICON.settings.size}
          color={secondary}
          strokeWidth={ICON.menu.stroke}
        />
      </View>
    </Press>
  );
}

/**
 * Opens a card of [groups] next to the title whose long press calls it (call
 * it from a `TitleLongPress`'s `open`), each group's current choice checked
 * (`titleChoiceGroup` makes a group). The finger that long-pressed can slide
 * onto a choice and lift, or the card stays open to tap. Choosing one closes
 * the card and hands it to its group's `choose`. [label] names the card for
 * screen readers. [link] adds a last row that opens another card in its place.
 */
export const openTitleChoiceGroups = ({
  label,
  groups,
  link,
}: {
  label: string;
  groups: readonly CardGroup[];
  link?: TitleCardLink | undefined;
}): void => {
  const anchor = pressedRect();
  openOverlay({
    label,
    anchor,
    render: (close) => <ChoiceCard groups={groups} link={link} anchor={anchor} close={close} />,
  });
};

/**
 * Opens a card of [choices] next to the title whose long press calls it (call
 * it from a `TitleLongPress`'s `open`), [current] checked. The finger that
 * long-pressed can slide onto a choice and lift, or the card stays open to
 * tap. Choosing one closes the card and hands it to [choose]. [label] names
 * the card for screen readers. [link] adds a last row that opens another card.
 */
export const openTitleChoices = <T,>({
  label,
  choices,
  current,
  choose,
  link,
}: {
  label: string;
  choices: readonly TitleChoice<T>[];
  current: T;
  choose: (value: T) => void;
  link?: TitleCardLink | undefined;
}): void =>
  openTitleChoiceGroups({ label, groups: [titleChoiceGroup({ choices, current, choose })], link });
