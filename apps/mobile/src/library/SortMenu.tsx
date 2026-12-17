import { entryDivider, sortMenuFor, type MenuSort, type SortMenuChoice } from "@wave/core";
import { View } from "react-native";

import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { useOverlayFlow } from "@/overlay/flow";
import { openOverlay } from "@/overlay/overlay";
import { useThemeColor } from "@/theme/useThemeColor";

/** A criterion's row: taller than a plain choice, as the mock's 64dp rows. */
const ROW = CELL * 8;

/**
 * A direction pill, its touch target 48dp tall and at least 56dp wide: its short word, filled in
 * the foreground with the ground's ink when it's the sort shown. Screen readers read the full
 * option ("Date added, newest first").
 */
function DirectionPill<S>({
  choice,
  choose,
}: {
  choice: SortMenuChoice<S>;
  choose: (sort: S) => void;
}) {
  const ground = useThemeColor("background");
  const { selected } = choice;
  return (
    <TextButton
      tone="on-glass"
      label={choice.label}
      accessibilityLabel={choice.label}
      accessibilityState={{ selected }}
      onPress={() => choose(choice.sort)}
      style={{ minWidth: CELL * 7, alignItems: "center" }}
    >
      {(ink) => (
        <View
          className={selected ? "rounded-full bg-foreground" : "rounded-full"}
          style={{ minHeight: CELL * 4, paddingHorizontal: CELL * 1.5, justifyContent: "center" }}
        >
          <Text
            variant="footnote"
            weight={500}
            tone="none"
            style={{ color: selected ? ground : ink }}
          >
            {choice.pill}
          </Text>
        </View>
      )}
    </TextButton>
  );
}

/**
 * The Sort menu's card (Core's `sortMenuFor`): a row per criterion, its directions as pills on
 * the right, the sort shown filled; a criterion offered one way is a choice row of its own. At a
 * large font the pills wrap under the name.
 */
function SortMenu<S extends MenuSort>({
  sorts,
  current,
  choose,
}: {
  sorts: readonly S[];
  current: MenuSort;
  choose: (sort: S) => void;
}) {
  const flow = useOverlayFlow();
  const { language, strings } = useLocalisation();
  const rows = sortMenuFor(language)(sorts, current);
  return (
    <>
      <CatalogLine header className="mb-2">
        {strings.library.sortBy}
      </CatalogLine>
      <CardEntries>
        {rows.map((row, index) => {
          const divider = entryDivider(index, rows.length, flow);
          const [only] = row.choices;
          if (row.choices.length === 1 && only !== undefined && only.pill === null)
            return (
              <CardChoiceRow
                key={row.key}
                label={only.label}
                selected={only.selected}
                divider={divider}
                onPress={() => choose(only.sort)}
              />
            );
          return (
            <View key={row.key}>
              <View
                className="flex-row flex-wrap items-center"
                style={{ minHeight: ROW, columnGap: CELL }}
              >
                <Text
                  variant="body"
                  // Each pill reads the whole option, name included.
                  importantForAccessibility="no"
                  accessibilityElementsHidden
                  style={{ flexGrow: 1, flexShrink: 1, paddingVertical: CELL / 2 }}
                >
                  {row.name}
                </Text>
                <View className="flex-row" style={{ gap: CELL }}>
                  {row.choices.map((choice) => (
                    <DirectionPill key={choice.label} choice={choice} choose={choose} />
                  ))}
                </View>
              </View>
              {divider && (
                <View
                  pointerEvents="none"
                  style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
                >
                  <Hairline />
                </View>
              )}
            </View>
          );
        })}
      </CardEntries>
    </>
  );
}

/**
 * Opens the Sort menu next to the button whose press calls it: the [sorts] on offer, [current]
 * filled. One tap closes the card and hands the sort to [choose].
 */
export const openSortMenu = <S extends MenuSort>(
  sorts: readonly S[],
  current: MenuSort,
  choose: (sort: S) => void,
): void => {
  openOverlay({
    label: currentLocalisation().strings.library.sortBy,
    anchor: pressedRect(),
    render: (close) => (
      <SortMenu
        sorts={sorts}
        current={current}
        choose={(sort) => {
          close();
          choose(sort);
        }}
      />
    ),
  });
};
